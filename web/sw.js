// Keeps PocketFlash's own files in the browser so the app opens without a connection. Writing code,
// opening projects and flashing files you already have work offline; building needs the build server,
// and GitHub needs the internet.
//
// Every file is served from the cache straight away and refreshed in the background, so a new version
// shows up the next time the app is opened. Requests to other sites (the build server, GitHub) are left alone.

const CACHE = 'pocketflash';

// The whole app. tests/pwa.test.js checks that every file in web/ is listed here.
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'css/app.css',
  'js/app.js',
  'js/boards.js',
  'js/build.js',
  'js/bytes.js',
  'js/editor.js',
  'js/examples.js',
  'js/github.js',
  'js/projects.js',
  'js/projects-ui.js',
  'js/flash/esp32.js',
  'js/flash/iceprog.js',
  'js/flash/intelhex.js',
  'js/flash/md5.js',
  'js/flash/msp430bsl.js',
  'js/flash/picoboot.js',
  'js/flash/stk500v1.js',
  'js/flash/stk500v2.js',
  'js/flash/uf2.js',
  'js/usb/connect.js',
  'js/usb/drivers.js',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async cache => {
      // ?v= numbers on the page's own links only bust other caches; one copy of each file is enough here
      const cached = await cache.match(request, { ignoreSearch: true });
      const fresh = fetch(request)
        .then(response => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(fresh);
        return cached;
      }
      return (await fresh) || new Response('PocketFlash is offline and this file was never saved.', { status: 503 });
    }),
  );
});
