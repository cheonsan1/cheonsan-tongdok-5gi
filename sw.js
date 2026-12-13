/* 천산 성경통독 — 서비스 워커 (앱 껍데기 오프라인 캐시) */
var CACHE = 'td5-shell-v19';
var SHELL = [
  './', './index.html', './app.css?v=14', './app.js?v=10', './attend.js?v=11', './manifest.webmanifest',
  './assets/symbol-cheonsan.png', './assets/logo-cheonsan-ko.png', './assets/wordmark-cheonsan-en.png',
  './data/plan.json', './audio/manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png', './manual/'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) {
      return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // 본문 API·음원은 브라우저에 맡긴다
  var dest0 = req.destination || '';
  if (dest0 === 'audio' || dest0 === 'video') return;   // 음원은 캐시에 담지 않고 브라우저가 스트리밍하게 둔다

  var dest = req.destination || '';

  // 그림·아이콘은 캐시 우선
  if (dest === 'image') {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        cachePut(req, res); return res;
      });
    }));
    return;
  }

  // 문서·스크립트·스타일·JSON 은 네트워크 우선(업데이트가 바로 반영), 실패하면 캐시
  e.respondWith(fetch(req).then(function (res) {
    cachePut(req, res);
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) {
      return hit || caches.match('./index.html');
    });
  }));
});

function cachePut(req, res) {
  if (!res || !res.ok || res.type !== 'basic') return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); });
}
