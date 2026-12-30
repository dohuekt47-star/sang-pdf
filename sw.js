// Lưu toàn bộ ứng dụng vào máy để dùng khi không có mạng. Đổi số phiên bản mỗi lần cập nhật (cả dòng "Phiên bản" trong index.html).
const V = 'sang-pdf-4';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'render.js', 'scan.js', 'manifest.webmanifest',
  ...['pdf-lib.min', 'fontkit.min', 'jszip.min', 'docx-preview.min', 'exceljs.min', 'ssf'].map(f => `lib/${f}.js`),
  ...['Regular', 'Bold', 'Italic', 'BoldItalic'].map(f => `fonts/serif-${f}.ttf`),
  ...['latin-400', 'latin-700', 'vietnamese-400', 'vietnamese-700'].map(f => `fonts/ui-${f}.woff2`),
  'icons/icon-180.png', 'icons/icon-192.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('sang-pdf-') && n !== V).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))); });
