importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

const CACHE_NAME = 'pontodigital-cache-v7';
const urlsToCache = [
  '/',
  '/index.html',
  '/pwa-icon.png',
  '/pwa-icon-512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/aistudio/2739ef24-4de9-4140-923f-e4089e254503_01464727.png',
  '/assets/aistudio/fdcc8b99-0252-413a-a737-5b76cecc6b6d_a1ca81b4.png',
  '/manifest.json'
];

// Inicializa Firebase Messaging dentro do Service Worker principal (escopo único '/')
try {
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

  // Recebe notificações push com o aplicativo fechado ou tela desligada
  messaging.onBackgroundMessage((payload) => {
    const data = payload?.data || {};
    const title = payload?.notification?.title || data.title || '📌 Ponto Digital';
    const body = payload?.notification?.body || data.message || data.body || 'Você recebeu uma nova mensagem da empresa.';
    const targetUrl = data.link || data.url || '/#notifications';
    const rawBadge = data.unreadCount || payload?.notification?.badge;
    const badgeNum = rawBadge ? parseInt(String(rawBadge), 10) : 1;

    // Atualiza o contador numérico no ícone do aplicativo na tela inicial (Badging API)
    if (self.navigator && 'setAppBadge' in self.navigator) {
      if (!isNaN(badgeNum) && badgeNum > 0) {
        self.navigator.setAppBadge(badgeNum).catch(() => {});
      } else {
        self.navigator.setAppBadge().catch(() => {});
      }
    }

    // Notifica abas/janelas abertas em memória para disparar alerta sonoro imediato
    const broadcastPromise = self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        windowClients.forEach((client) => {
          client.postMessage({
            type: 'PUSH_RECEIVED',
            payload: { title, body, link: targetUrl, unreadCount: badgeNum, notificationId: data.notificationId || '' }
          });
        });
      })
      .catch(() => {});

    const notificationOptions = {
      body,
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
      self.registration.showNotification(title, notificationOptions)
    ]);
  });
} catch (err) {
  console.warn('[Service Worker] Aviso ao inicializar FCM compat:', err);
}

// Install a service worker and precache core shell
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[Service Worker] Precaching app shell...');
        return cache.addAll(urlsToCache);
      }).catch(err => {
        console.warn('[Service Worker] Precaching warning:', err);
      })
  );
});

// Activate the service worker and remove outdated caches
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Removing old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => {
      return self.clients.claim();
    })
  );
});

// Fetch handler - Network-First with Cache Fallback
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api') || url.pathname.includes('firestore') || url.pathname.includes('__')) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.mode === 'navigate') {
            return caches.match('/');
          }
        });
      })
  );
});

// Sincronização manual do badge pelo app em primeiro plano
self.addEventListener('message', event => {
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

// Ao tocar na notificação, abre o app direto na tela de mensagens
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const targetLink = event.notification.data?.link || event.notification.data?.url || '/#notifications';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
      for (const client of windowClients) {
        if ('focus' in client && client.url && client.url.includes(self.location.origin)) {
          if ('navigate' in client) {
            client.navigate(targetLink).catch(() => {});
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetLink);
      }
    })
  );
});
