// 앱 화면 파일을 저장해 빨리 열리게 한다. 자료(data/)는 늘 새로 받아 보고, 안 되면 저장본을 쓴다.
const CACHE = 'divmaster-v0.7.5';
const FILES = ['./', 'gate.js', 'index.html', 'css/app.css', 'js/engine.js', 'js/rank-rules.js', 'js/qr.js', 'js/chart.js', 'js/app.js', 'updater.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'data/index.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => c.add(new Request(f, { cache: 'no-cache' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('divmaster-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 파일 주고받기 — 모든 앱 공통(고칠 때는 집 PC '클로드\도구\웹앱비밀번호\sw.src.js' 를 바꿔 한꺼번에 넣는다)
// 인터넷이 되면 새 파일, 늦거나(화면 3초·나머지 10초, 저장본으로 연 화면은 모두 3초) 끊기거나 오류 답이 오면 저장해 둔 파일을 준다.
const fromSaved = new Set(); // 저장본으로 연 화면 — 나머지 파일도 저장본으로 줘서 버전이 섞이지 않게 한다
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET') return;
  if (typeof LIB === 'string' && q.url === LIB) { e.respondWith(caches.match(LIB).then((r) => r || fetch(q))); return; }
  if (u.origin !== location.origin || u.searchParams.has('upd')) return; // 새 버전 확인은 늘 서버에서
  const page = q.mode === 'navigate', id = u.origin + u.pathname; // ?t= ?v= 가 달라도 한 벌만 저장
  let keep = Promise.resolve();
  const net = fetch(q, { cache: 'no-cache' }).then((r) => {
    if (r.status === 200 && r.type === 'basic') { const copy = r.clone(); keep = caches.open(CACHE).then((c) => c.put(id, copy)).catch(() => {}); }
    return r;
  });
  e.waitUntil(net.then(() => keep, () => {}));
  e.respondWith((async () => {
    const old = await caches.open(CACHE).then((c) => c.match(id, { ignoreSearch: true, ignoreVary: true })).catch(() => null);
    if (!old) {
      try { return await net; } catch (x) { return page && id !== self.registration.scope && await caches.match(self.registration.scope) ? Response.redirect(self.registration.scope) : Response.error(); }
    }
    if (!page && q.destination && fromSaved.has(e.clientId)) return old;
    const r = await Promise.race([net.catch(() => null), new Promise((ok) => setTimeout(ok, page || fromSaved.has(e.clientId) ? 3000 : 10000))]);
    if (r && (r.ok || r.type === 'opaqueredirect')) return r;
    if (page && e.resultingClientId) fromSaved.add(e.resultingClientId);
    return old;
  })());
});
