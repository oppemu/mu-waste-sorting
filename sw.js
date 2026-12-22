// Cache only the static mock. Bump REVISION whenever any file below changes.
// This worker never caches data returned by an API, handles POSTs or schedules retries.
'use strict';
const REVISION = 'v5-inline-membership-16';
const SCOPE = self.registration.scope;
const PREFIX = 'mu-waste-sorting-shell:' + SCOPE + ':';
const CACHE = PREFIX + REVISION;
const appURL = file => new URL(file, SCOPE).href;
const PAGES = new Set(['index.html', 'team.html', 'admin.html'].map(appURL));
const VERSIONED = new Set(['config.js?v=20261222-2', 'config.js?v=20261222-4', 'config.js?v=20261222-16', 'js/student-membership.js?v=20261222-16', 'js/gh-bridge.js?v=20261222-16', 'js/app.js?v=20261222-16', 'clay.css?v=20261222-2', 'clay.css?v=20261222-16', 'staff.css?v=20261222-13', 'js/staff.js?v=20261222-13'].map(appURL));
const STATIC = new Set([
  ...VERSIONED,
  ...PAGES,
  ...['landscape','scale','bell','beacon','check','pet','glass','plastic','skewer',
    'cutlery','fibre','food','water','landfill'].map(id => appURL('models/'+id+'.glb')),
  ...['styles.css', 'staff.css', 'manifest.webmanifest',
    'js/icons.js', 'js/common.js',
    'js/gh-bridge.js?v=20261222-16', 'js/live.js', 'js/staff.js', 'js/notices.js', 'js/app.js', 'js/install.js',
    'assets/Anuphan.ttf', 'assets/Mali-Bold.ttf', 'assets/physical-environment-logo.png', 'js/header-mascot.js', 'js/student-menu.js', 'config.js', 'native.css', 'clay.css', 'js/native.js', 'js/clay.min.js', 'js/enhance.js', 'js/graphics.js', 'assets/landscape.svg', 'assets/app.svg',
    'assets/app180.png', 'assets/app192.png', 'assets/app512.png'].map(appURL)
]);

self.addEventListener('install', event => {
  // The previous complete cache remains available if the new shell fails to install.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...STATIC].map(url =>
    new Request(url, {cache: 'reload', credentials: 'omit', redirect: 'error'})))).then(()=>self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const base = url.origin + url.pathname;
  let file = VERSIONED.has(request.url) ? request.url : base;
  if (request.mode === 'navigate') {
    // Only the page template is shared. The page itself validates event and point.
    if (file === SCOPE) file = appURL('index.html');
    if (!PAGES.has(file)) return;
  } else if ((url.search && !VERSIONED.has(request.url)) || !STATIC.has(file) || PAGES.has(file)) return;

  // Prefer current VS Code edits online. No runtime writes, including QR URLs or user assets.
  const revalidate = [appURL('config.js'), appURL('clay.css')].includes(base);
  event.respondWith(fetch(request, revalidate ? {cache: 'no-cache'} : {}).catch(async error => {
    const cached = await (await caches.open(CACHE)).match(file, {ignoreVary: true});
    if (!cached) throw error;
    return cached;
  }));
});
