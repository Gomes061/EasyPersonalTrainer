// Service worker: deixa o app funcionar offline (cache primeiro).
// A cada nova entrega: aumente VERSAO e acrescente novos arquivos em ARQUIVOS.
const VERSAO = 'v7';
const CACHE = `personal-${VERSAO}`;
const ARQUIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js',
  'js/core/config.js', 'js/core/db.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/zip.js', 'js/core/forms.js',
  'js/modules/dashboard.js', 'js/modules/alunos.js', 'js/modules/ajustes.js',
  'js/modules/consentimento.js', 'js/modules/anamnese.js', 'js/modules/avaliacoes.js', 'js/modules/midia.js', 'js/modules/periodizacao.js', 'js/modules/ciclos.js', 'js/modules/treino.js', 'js/modules/historico.js', 'js/modules/evolucao.js', 'js/modules/financeiro.js', 'js/modules/relatorios.js', 'js/core/seguranca.js', 'js/modules/agenda.js', 'js/modules/atencao.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' evita copiar arquivos velhos do cache HTTP do navegador
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('personal-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? fetch(req).then((res) => {
      if (res.ok) {
        const copia = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copia));
      }
      return res;
    })).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : Response.error())),
  );
});
