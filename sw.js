// غيّر رقم النسخة عند أي تعديل على ملفات الموقع، ليأخذ المستخدمون النسخة الجديدة
const VERSION = 'hisn-v14';

// صفحات المصحف ليها كاش مستقل، ومش بيتمسح أبدًا مع تحديث نسخة الموقع
const PAGES_CACHE = 'hisn-pages-v1';

const CORE_FILES = [
  './',
  './index.html',
  './quran.html',
  './fonts/amiri-quran.woff2',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// مواقع الخطوط والأيقونات: نحفظها أول مرة نفتح فيها بالإنترنت
const CDN_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com'
];

// لو الإنترنت بطيء جدًا نفتح من الحفظ بعد المدة دي (بالمللي ثانية)
const NAVIGATE_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      // cache: 'reload' عشان نجيب الملفات الجديدة فعلًا ومن كاش المتصفح (GitHub Pages بيحفظ 10 دقايق)
      cache.addAll(CORE_FILES.map((url) => new Request(url, { cache: 'reload' })))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          // نمسح نسخ الموقع القديمة بس — كاش صفحات المصحف بيفضل زي ما هو
          .filter((k) => k !== VERSION && k !== PAGES_CACHE && /^hisn-v\d+$/.test(k))
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function isCacheable(response) {
  return response && (response.ok || response.type === 'opaque');
}

function isPageImage(url) {
  return url.pathname.indexOf('/quran-pages/') !== -1;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1) فتح صفحة: من الإنترنت أولاً (لنحصل على آخر تحديث)، وإلا من الحفظ
  if (request.mode === 'navigate') {
    const network = fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        const key = url.pathname.endsWith('/') ? './index.html' : './' + url.pathname.split('/').pop();
        caches.open(VERSION).then((cache) => cache.put(key, copy));
      }
      return response;
    });

    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), NAVIGATE_TIMEOUT)
    );

    // لو مفيش نت: ندوّر على نفس الصفحة في الحفظ (بأي query string)،
    // ولو مش موجودة نرجّع الصفحة المطلوبة نفسها، وبعدها الرئيسية
    const fallbackKey = /quran\.html$/.test(url.pathname) ? './quran.html' : './index.html';
    const cached = caches.match(request, { ignoreSearch: true })
      .then((hit) => hit || caches.match(fallbackKey, { ignoreSearch: true }))
      .then((hit) => hit || caches.match('./index.html'));

    event.respondWith(
      Promise.race([network, timeout]).catch(() => cached.then((hit) => hit || network))
    );
    event.waitUntil(network.catch(() => {}));
    return;
  }

  // 2) صور المصحف: كاش مستقل بيعيش مهما اتحدّث الموقع
  if (url.origin === self.location.origin && isPageImage(url)) {
    event.respondWith(
      caches.open(PAGES_CACHE).then((cache) =>
        cache.match(request, { ignoreSearch: true }).then((hit) => {
          if (hit) return hit;
          return fetch(request).then((response) => {
            if (isCacheable(response)) cache.put(request, response.clone());
            return response;
          });
        })
      )
    );
    return;
  }

  // 3) باقي ملفات موقعنا: من الحفظ أولاً
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((hit) => {
        if (hit) return hit;
        return fetch(request).then((response) => {
          if (isCacheable(response)) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // 4) الخطوط والأيقونات: نعرض المحفوظ فوراً ونحدّثه في الخلفية
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(VERSION).then((cache) =>
        cache.match(request).then((hit) => {
          const network = fetch(request)
            .then((response) => {
              if (isCacheable(response)) cache.put(request, response.clone());
              return response;
            })
            .catch(() => hit);
          return hit || network;
        })
      )
    );
    return;
  }

  // 5) أي شيء آخر (مواقيت الصلاة، بث الإذاعة، Google Analytics) يمر كما هو بدون حفظ
});
