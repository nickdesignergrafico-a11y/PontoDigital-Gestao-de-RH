import { 
  collection, 
  addDoc, 
  serverTimestamp, 
  doc, 
  updateDoc, 
  arrayUnion, 
  deleteDoc, 
  query, 
  where, 
  getDocs, 
  writeBatch 
} from 'firebase/firestore';
import { getToken, onMessage } from 'firebase/messaging';
import { db, getFirebaseMessaging } from './firebase';
import { playMessageAlertSound } from './soundAlert';

export type NotificationType = 'info' | 'success' | 'warning' | 'error';

/**
 * Cria uma notificação no Firestore e dispara o envio de Push Notification via Firebase FCM
 */
export const createNotification = async (
  userId: string,
  title: string,
  message: string,
  type: NotificationType = 'info',
  link?: string
) => {
  try {
    // 1. Grava no Firestore para histórico do colaborador
    const docRef = await addDoc(collection(db, 'notifications'), {
      userId,
      title,
      message,
      type,
      read: false,
      link: link || '',
      createdAt: serverTimestamp(),
    });

    // 2. Dispara Push Notification em background via Firebase FCM através do backend
    fetch('/api/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserIds: [userId],
        title,
        message,
        type,
        link: link || '/#notifications',
        notificationId: docRef.id,
      })
    }).catch(err => {
      console.warn('Disparo de Push FCM em segundo plano:', err);
    });

  } catch (error) {
    console.error('Error creating notification:', error);
  }
};

/**
 * Cria notificações em lote para múltiplos colaboradores e dispara Push FCM de alta prioridade
 */
export const createBulkNotifications = async (
  userIds: string[],
  title: string,
  message: string,
  type: NotificationType = 'info',
  link?: string
) => {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  try {
    const chunkSize = 400;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((uid) => {
        const ref = doc(collection(db, 'notifications'));
        batch.set(ref, {
          userId: uid,
          title,
          message,
          type,
          read: false,
          link: link || '',
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    fetch('/api/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserIds: uniqueIds,
        title,
        message,
        type,
        link: link || '/#notifications',
        notificationId: `bulk-${Date.now()}`,
      })
    }).catch(err => {
      console.warn('Disparo em lote de Push FCM:', err);
    });
  } catch (error) {
    console.error('Error creating bulk notifications:', error);
  }
};

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallbackValue), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallbackValue);
      });
  });
}

export interface EnableAlertsResult {
  permission: NotificationPermission | 'unsupported';
  status: 'granted' | 'denied' | 'default' | 'unsupported' | 'timeout';
  token: string | null;
  message: string;
}

async function getUnifiedServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  try {
    const reg = await withTimeout<ServiceWorkerRegistration | undefined>(
      navigator.serviceWorker.register('/sw.js', { scope: '/' }),
      5000,
      undefined
    );
    if (!reg) return undefined;

    if (reg.active) return reg;

    const readyReg = await withTimeout<ServiceWorkerRegistration | undefined>(
      navigator.serviceWorker.ready,
      5000,
      reg
    );
    return readyReg || reg;
  } catch (err) {
    console.warn('Aviso no registro do Service Worker unificado:', err);
    return undefined;
  }
}

/**
 * Solicita permissão de notificação mantendo o gesto do usuário (sem await antes do requestPermission)
 * e registra o token FCM com timeouts seguros para nunca travar em "Ativando...".
 */
export const enablePushAndSoundAlerts = async (
  userId: string,
  vapidKey?: string
): Promise<EnableAlertsResult> => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      permission: 'unsupported',
      status: 'unsupported',
      token: null,
      message: 'Este navegador não suporta notificações push. O alerta sonoro dentro do app continua ativo.',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  let timedOut = false;

  // IMPORTANTE: chamar requestPermission() ANTES de qualquer await para manter o gesto do usuário (iOS/Chrome)
  if (permission === 'default') {
    const permResult = await withTimeout<NotificationPermission | 'timeout'>(
      Promise.resolve(Notification.requestPermission()),
      8000,
      'timeout'
    );
    if (permResult === 'timeout') {
      timedOut = true;
      permission = Notification.permission;
    } else {
      permission = permResult;
    }
  }

  if (permission === 'denied') {
    return {
      permission,
      status: 'denied',
      token: null,
      message: 'Notificações bloqueadas no navegador. Toque no cadeado ao lado do endereço do site e mude Notificações para "Permitir".',
    };
  }

  if (permission !== 'granted') {
    let inIframe = false;
    try {
      inIframe = window.self !== window.top;
    } catch {
      inIframe = true;
    }
    return {
      permission,
      status: timedOut ? 'timeout' : 'default',
      token: null,
      message: inIframe
        ? 'O navegador bloqueou o pedido de permissão dentro desta pré-visualização. Abra o app pelo link direto ou instale na tela inicial para ativar.'
        : 'Permissão de notificação não confirmada. Tente novamente e toque em "Permitir" no aviso do navegador.',
    };
  }

  // Permissão concedida! Agora tenta registrar Service Worker e Token FCM com timeout seguro
  let token: string | null = null;
  try {
    const swRegistration = await getUnifiedServiceWorkerRegistration();
    const messaging = await withTimeout(getFirebaseMessaging(), 4000, null);

    if (messaging && swRegistration) {
      token = await withTimeout<string | null>(
        getToken(messaging, {
          serviceWorkerRegistration: swRegistration,
          vapidKey: vapidKey || undefined,
        }),
        8000,
        null
      );
    }
  } catch (err) {
    console.warn('Aviso ao gerar token FCM:', err);
  }

  if (userId) {
    const userRef = doc(db, 'users', userId);
    const updatePayload: Record<string, any> = {
      pushEnabled: true,
      lastFCMTokenUpdate: new Date().toISOString(),
    };
    if (token) {
      updatePayload.fcmToken = token;
      updatePayload.fcmTokens = arrayUnion(token);
    }
    await withTimeout(
      updateDoc(userRef, updatePayload).catch((err) => {
        console.warn('Erro ao atualizar status de push no Firestore:', err);
      }),
      4000,
      undefined
    );
  }

  return {
    permission: 'granted',
    status: 'granted',
    token,
    message: token
      ? 'Alertas sonoros e notificações com tela desligada ativados com sucesso!'
      : 'Permissão concedida e alertas sonoros ativados neste navegador!',
  };
};

/**
 * Obtém o token do Firebase Cloud Messaging (FCM) e salva no perfil do usuário no Firestore
 */
export const requestAndSaveFCMToken = async (userId: string, vapidKey?: string): Promise<string | null> => {
  const result = await enablePushAndSoundAlerts(userId, vapidKey);
  return result.token;
};

/**
 * Sincroniza silenciosamente o FCM Token no login caso a permissão já esteja concedida
 */
export const syncExistingFCMToken = async (userId: string): Promise<string | null> => {
  if (typeof window === 'undefined' || !('Notification' in window)) return null;
  if (Notification.permission !== 'granted') return null;
  return requestAndSaveFCMToken(userId);
};

/**
 * Ouve mensagens FCM em primeiro plano (quando a tela do app está aberta)
 */
export const listenToForegroundFCM = async (onMessageCallback: (payload: any) => void) => {
  try {
    const messaging = await getFirebaseMessaging();
    if (!messaging) return () => {};

    const unsubscribe = onMessage(messaging, (payload) => {
      console.log('[FCM] Mensagem recebida em primeiro plano:', payload);
      onMessageCallback(payload);
    });

    return unsubscribe;
  } catch (err) {
    console.warn('Erro ao escutar mensagens FCM em primeiro plano:', err);
    return () => {};
  }
};

/**
 * Solicita permissão para notificações do navegador (Push local e Firebase)
 */
export const requestNotificationPermission = async (): Promise<NotificationPermission> => {
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'default') {
      try {
        const permission = await Notification.requestPermission();
        return permission;
      } catch (err) {
        console.error('Erro ao pedir permissão para notificações:', err);
        return 'default';
      }
    }
    return Notification.permission;
  }
  return 'denied';
};

/**
 * Dispara alerta sonoro + notificação nativa do sistema/navegador (compatível com Android PWA e Desktop)
 */
export const sendBrowserNotification = (
  title: string,
  body: string,
  link?: string,
  skipSound = false
) => {
  // Toca o alerta sonoro + vibração imediatamente (exceto se um alarme específico já foi tocado)
  if (!skipSound) {
    playMessageAlertSound();
  }

  // Ponte Kodular/AppInventor WebViewString para disparar o Notifier nativo no APK
  if (typeof window !== 'undefined' && (window as any).AppInventor) {
    try {
      const payload = {
        action: 'notification',
        title,
        message: body,
        link: link || ''
      };
      (window as any).AppInventor.setWebViewString(JSON.stringify(payload));
    } catch (err) {
      console.error('Erro ao enviar sinal para o Kodular/AppInventor:', err);
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    const options: any = {
      body,
      icon: '/pwa-icon.png',
      badge: '/pwa-icon.png',
      tag: `ponto-digital-alert-${Date.now()}`,
      renotify: true,
      silent: false,
      vibrate: [250, 100, 250, 100, 250],
      data: { link: link || '/#notifications', url: link || '/#notifications' }
    };

    // Prefere ServiceWorkerRegistration.showNotification (obrigatório no Chrome Android)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => {
          try {
            const notification = new Notification(title, options);
            notification.onclick = () => {
              window.focus();
              if (link) {
                const sanitized = link.startsWith('#') ? link.substring(1) : link;
                window.location.hash = sanitized;
              }
            };
          } catch (err) {
            console.debug('Fallback Notification erro:', err);
          }
        });
      return;
    }

    try {
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        if (link) {
          const sanitized = link.startsWith('#') ? link.substring(1) : link;
          window.location.hash = sanitized;
        }
      };
    } catch (err) {
      console.error('Erro ao disparar notificação do navegador:', err);
    }
  }
};

/**
 * Exclui uma notificação específica do Firestore
 */
export const deleteNotification = async (id: string): Promise<boolean> => {
  try {
    await deleteDoc(doc(db, 'notifications', id));
    return true;
  } catch (err) {
    console.error('Erro ao excluir notificação:', err);
    return false;
  }
};

/**
 * Exclui múltiplas notificações por lista de IDs
 */
export const deleteMultipleNotifications = async (ids: string[]): Promise<boolean> => {
  if (!ids.length) return true;
  try {
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.delete(doc(db, 'notifications', id));
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.error('Erro ao excluir lista de notificações:', err);
    return false;
  }
};

/**
 * Exclui todas as notificações lidas de um usuário
 */
export const deleteReadNotifications = async (userId: string): Promise<boolean> => {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userId),
      where('read', '==', true)
    );
    const snap = await getDocs(q);
    if (snap.empty) return true;

    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.error('Erro ao excluir notificações lidas:', err);
    return false;
  }
};

/**
 * Exclui todas as notificações de um usuário
 */
export const deleteAllNotifications = async (userId: string): Promise<boolean> => {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userId)
    );
    const snap = await getDocs(q);
    if (snap.empty) return true;

    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.error('Erro ao excluir todas as notificações:', err);
    return false;
  }
};

/**
 * Dispara envio de notificação push de teste para o dispositivo
 */
export const sendTestPush = async (uid: string, token?: string): Promise<{ success: boolean; message: string }> => {
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, token })
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, message: err.message || 'Falha na conexão com o servidor' };
  }
};
