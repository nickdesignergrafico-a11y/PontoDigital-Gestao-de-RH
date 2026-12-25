importScripts('https://www.gstatic.com/firebasejs/10.13.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.2/firebase-messaging-compat.js');

// Configuração oficial do Firebase para o Service Worker do FCM
firebase.initializeApp({
  projectId: "ponto-digital-1b9c2",
  appId: "1:214648846167:web:fee694e6a41fa82898b012",
  apiKey: "AIzaSyA9rZGkNSJ6gUzM1AYIuwSOEDA72V9Qo40",
  authDomain: "ponto-digital-1b9c2.firebaseapp.com",
  firestoreDatabaseId: "pontodigital",
  storageBucket: "ponto-digital-1b9c2.firebasestorage.app",
  messagingSenderId: "214648846167"
});

const messaging = firebase.messaging();

// Handler de mensagens FCM em segundo plano (com o app fechado ou tela desligada)
messaging.onBackgroundMessage(async (payload) => {
  const dados = payload?.data || {};
  const notificationTitle =
    dados.titulo || payload?.notification?.title || dados.title || '📌 Ponto Digital';
  const notificationBody =
    dados.corpo ||
    payload?.notification?.body ||
    dados.message ||
    dados.body ||
    'Você tem uma nova mensagem no ponto.';
  const targetUrl = dados.link || dados.url || '/#notifications';

  const rawBadge = dados.naoLidas ?? dados.unreadCount ?? payload?.notification?.badge;
  const total = Number(rawBadge || 0);

  // Atualiza ou limpa o contador no ícone do aplicativo (Badging API)
  if (self.navigator) {
    try {
      if (total > 0 && typeof self.navigator.setAppBadge === 'function') {
        await self.navigator.setAppBadge(total);
      } else if (typeof self.navigator.clearAppBadge === 'function') {
        await self.navigator.clearAppBadge();
      }
    } catch {
      // Ignora silenciosamente se não suportado neste ambiente
    }
  }

  const broadcastPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windowClients) => {
      windowClients.forEach((client) => {
        client.postMessage({
          type: 'PUSH_RECEIVED',
          payload: {
            title: notificationTitle,
            body: notificationBody,
            link: targetUrl,
            unreadCount: total,
            notificationId: dados.notificationId || ''
          }
        });
      });
    })
    .catch(() => {});

  const notificationOptions = {
    body: notificationBody,
    icon: '/pwa-icon.png',
    badge: '/pwa-icon.png',
    vibrate: [250, 100, 250, 100, 250],
    silent: false,
    requireInteraction: true,
    renotify: true,
    tag: dados.notificationId ? `ponto-digital-msg-${dados.notificationId}` : 'mensagens-ponto',
    data: {
      ...dados,
      url: targetUrl,
      link: targetUrl,
      unreadCount: total,
      naoLidas: total,
      receivedAt: Date.now()
    }
  };

  await broadcastPromise;
  return self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SET_APP_BADGE') {
    const count = Number(event.data.count || 0);
    if (self.navigator) {
      if (count > 0 && typeof self.navigator.setAppBadge === 'function') {
        self.navigator.setAppBadge(count).catch(() => {});
      } else if (count <= 0 && typeof self.navigator.clearAppBadge === 'function') {
        self.navigator.clearAppBadge().catch(() => {});
      }
    }
  }
});

// Ao clicar na notificação push do sistema operacional
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || event.notification.data?.link || '/#notifications';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client && client.url && client.url.includes(self.location.origin)) {
          if ('navigate' in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
