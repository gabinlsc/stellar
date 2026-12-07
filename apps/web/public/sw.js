// Service worker de STELLAR : rend l'application installable et affiche une page hors ligne.
// Seuls les fichiers statiques sont gardés en cache. L'API et le temps réel ne passent JAMAIS par le cache :
// une partie se joue en ligne, le serveur seul fait foi.
const VERSION = 'stellar-v1';
const OFFLINE = '/hors-ligne';
const PRECACHE = [OFFLINE, '/icons/icon-192.png', '/icons/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;

  // Pages : toujours le réseau ; hors ligne, la page d'attente.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match(OFFLINE).then((r) => r || new Response('Hors ligne', { status: 503 })),
      ),
    );
    return;
  }

  // Fichiers immuables (noms versionnés) : le cache d'abord.
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname.startsWith('/icons/')
  ) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
