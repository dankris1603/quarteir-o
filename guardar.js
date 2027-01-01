// Guarda o jogo inteiro no aparelho e o entrega dali, com ou sem rede. servir.mjs preenche as duas linhas abaixo:
// a versao muda com qualquer arquivo de web/, e e ela que faz o navegador buscar tudo de novo.
const VERSAO = "b2ec1f07268dd202";
const ARQUIVOS = ["./", "cena.wgsl", "comum.wgsl", "estilo.css", "folego.js", "index.html", "medir.js", "menu.js", "modelos.bin", "pintar.js", "principal.js", "quarteirao.wasm", "semrede.js", "som.js", "telas.wgsl", "texturas.wgsl", "toque.js"];
const PREFIXO = "quarteirao-";

// ou guarda tudo, ou nao vale: um jogo pela metade nao abre
self.addEventListener("install", e => e.waitUntil(
  caches.open(PREFIXO + VERSAO).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: "reload" }))))));

self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const nome of await caches.keys()) if (nome.startsWith(PREFIXO) && nome !== PREFIXO + VERSAO) await caches.delete(nome);
  await self.clients.claim();
})()));

self.addEventListener("message", e => { if (e.data === "assumir") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(PREFIXO + VERSAO).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r ?? fetch(e.request)));
});
