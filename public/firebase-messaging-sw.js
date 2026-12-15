importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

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
messaging.onBackgroundMessage((payload) => {
  const data = payload?.data || {};
  const notificationTitle = payload?.notification?.title || data.title || '📌 Ponto Digital';
  const notificationBody = payload?.notification?.body || data.message || data.body || 'Você possui uma nova mensagem da empresa.';
  const targetUrl = data.link || data.url || '/#notifications';
  const rawBadge = data.unreadCount || payload?.notification?.badge;
  const badgeNum = rawBadge ? parseInt(String(rawBadge), 10) : 1;

  // Atualiza o contador de mensagens no ícone do aplicativo (Badging API)
  if (self.navigator && 'setAppBadge' in self.navigator) {
    if (!isNaN(badgeNum) && badgeNum > 0) {
      self.navigator.setAppBadge(badgeNum).catch(() => {});
    } else {
      self.navigator.setAppBadge().catch(() => {});
    }
  }

  const broadcastPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windowClients) => {
      windowClients.forEach((client) => {
        client.postMessage({
          type: 'PUSH_RECEIVED',
          payload: { title: notificationTitle, body: notificationBody, link: targetUrl, unreadCount: badgeNum, notificationId: data.notificationId || '' }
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
    tag: data.notificationId ? `ponto-digital-msg-${data.notificationId}` : `ponto-digital-msg-${Date.now()}`,
    data: {
      ...data,
      url: targetUrl,
      link: targetUrl,
      unreadCount: badgeNum,
      receivedAt: Date.now()
    }
  };

  return Promise.all([
    broadcastPromise,
    self.registration.showNotification(notificationTitle, notificationOptions)
  ]);
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SET_APP_BADGE') {
    const count = Number(event.data.count || 0);
    if (self.navigator) {
      if (count > 0 && 'setAppBadge' in self.navigator) {
        self.navigator.setAppBadge(count).catch(() => {});
      } else if (count <= 0 && 'clearAppBadge' in self.navigator) {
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
