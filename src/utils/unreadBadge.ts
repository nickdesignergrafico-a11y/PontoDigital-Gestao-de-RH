import {
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  updateDynamicFaviconBadge,
  updateDocumentTitleBadge,
} from "../lib/badgeManager";

type NavigatorWithBadge = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export interface NovaMensagemInfo {
  id: string;
  title?: string;
  message?: string;
  link?: string;
}

const NOTIFICATIONS_COLLECTION = "notifications";
const RECIPIENT_FIELD = "userId";
const READ_FIELD = "read";

function syncBadgeWithServiceWorker(total: number): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: "SET_APP_BADGE",
        count: total,
      });
    }
    navigator.serviceWorker.getRegistration?.().then((reg) => {
      reg?.active?.postMessage({ type: "SET_APP_BADGE", count: total });
    }).catch(() => {});
  } catch {
    // Ignora silenciosamente quando o Service Worker não estiver disponível
  }
}

export async function atualizarBadgeIcone(total: number): Promise<void> {
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));

  if (typeof document !== "undefined") {
    updateDynamicFaviconBadge(safeTotal);
    updateDocumentTitleBadge(safeTotal);
  }

  if (typeof navigator === "undefined") return;
  const nav = navigator as NavigatorWithBadge;

  syncBadgeWithServiceWorker(safeTotal);

  try {
    if (safeTotal > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(safeTotal);
    } else if (typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch (erro) {
    console.error("Falha ao atualizar badge do ícone:", erro);
  }
}

export function observarMensagensNaoLidas(
  db: Firestore,
  colaboradorId: string,
  aoAtualizar: (total: number) => void,
  aoNovaMensagem?: (mensagem: NovaMensagemInfo) => void
) {
  const q = query(
    collection(db, NOTIFICATIONS_COLLECTION),
    where(RECIPIENT_FIELD, "==", colaboradorId),
    where(READ_FIELD, "==", false)
  );

  const seenIds = new Set<string>();
  let isInitialLoad = true;

  return onSnapshot(
    q,
    (snapshot) => {
      const total = snapshot.size;
      void atualizarBadgeIcone(total);
      aoAtualizar(total);

      if (isInitialLoad) {
        snapshot.docs.forEach((documento) => seenIds.add(documento.id));
        isInitialLoad = false;
        return;
      }

      if (aoNovaMensagem) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === "added" && !seenIds.has(change.doc.id)) {
            seenIds.add(change.doc.id);
            const data = change.doc.data() as {
              title?: string;
              message?: string;
              link?: string;
            };
            aoNovaMensagem({
              id: change.doc.id,
              title: data.title,
              message: data.message,
              link: data.link,
            });
          }
        });
      }
    },
    (erro) => {
      console.error("Erro ao observar mensagens não lidas:", erro);
    }
  );
}

export async function marcarMensagensComoLidas(
  db: Firestore,
  colaboradorId: string
): Promise<void> {
  const q = query(
    collection(db, NOTIFICATIONS_COLLECTION),
    where(RECIPIENT_FIELD, "==", colaboradorId),
    where(READ_FIELD, "==", false)
  );

  const snapshot = await getDocs(q);
  if (snapshot.empty) {
    await atualizarBadgeIcone(0);
    return;
  }

  const chunkSize = 400;
  for (let i = 0; i < snapshot.docs.length; i += chunkSize) {
    const chunk = snapshot.docs.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((documento) => {
      batch.update(documento.ref, { [READ_FIELD]: true });
    });
    await batch.commit();
  }

  await atualizarBadgeIcone(0);
}
