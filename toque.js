// Controles na tela para celular. Viram os mesmos bits de tecla e o mesmo movimento de mouse; o que fazem e decidido no Blood.
const [W, A, S, D, SHIFT, E, R, ESPACO] = [1, 2, 4, 8, 16, 32, 256, 512];
/** Fracao do raio em que o direcional ainda conta como parado. */
const FOLGA = 0.3;
/** O mesmo para o volante, que e gradual, e o quanto ele e suave perto do meio. */
const FOLGA_VOLANTE = 0.06, CURVA = 1.6;
const AO_VOLANTE = 2;
/** Um dedo anda menos que um mouse. */
const GIRO = 2.2;

export const TEM_DEDOS = matchMedia("(pointer: coarse)").matches;

function criar(nome, texto, pai) {
  const b = document.createElement("button");
  b.id = nome;
  b.textContent = texto;
  b.tabIndex = -1;
  pai.append(b);
  return b;
}

/** Tela cheia e deitada. Onde o navegador nao deixar, o jogo segue como esta. */
export async function deitar() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await screen.orientation.lock("landscape");
  } catch { /* sem suporte */ }
}

/** Monta os controles e devolve quem os le: soma o giro da camera em `mover` e responde os bits apertados. */
export function abrirToque(lona, menu) {
  document.body.classList.add("dedos");
  const pai = document.createElement("div");
  pai.id = "toque";
  document.body.insertBefore(pai, document.getElementById("menu"));
  const base = document.createElement("div"), bola = document.createElement("div");
  base.id = "direcional";
  base.append(bola);
  pai.append(base);

  const seguras = new Map();
  let tocadas = 0, rumo = 0, lugar = 0, timao = 0, mx = 0, my = 0;
  const apertar = (id, bits) => { seguras.set(id, bits); tocadas |= bits; };

  let dedo = null, px = 0, py = 0;
  /** A pe, o direcional sao quatro teclas; ao volante, so gira, e os pedais ficam no outro polegar. */
  const ler_direcional = () => {
    const dirige = lugar === AO_VOLANTE, forca = Math.max(0, (Math.abs(px) - FOLGA_VOLANTE) / (1 - FOLGA_VOLANTE));
    timao = dirige ? Math.sign(px) * forca ** CURVA : 0;
    rumo = dirige ? 0 : (py < -FOLGA ? W : 0) | (py > FOLGA ? S : 0) | (px < -FOLGA ? A : 0) | (px > FOLGA ? D : 0);
    tocadas |= rumo;
    const meia = base.clientWidth / 2;
    bola.style.transform = `translate(${px * meia * 0.7}px, ${dirige ? 0 : py * meia * 0.7}px)`;
  };
  const guiar = e => {
    const r = base.getBoundingClientRect(), raio = r.width / 2;
    const x = (e.clientX - r.left) / raio - 1, y = (e.clientY - r.top - r.height / 2) / raio;
    const longe = lugar === AO_VOLANTE ? Math.max(1, Math.abs(x)) : Math.max(1, Math.hypot(x, y));
    [px, py] = [x / longe, y / longe];
    ler_direcional();
  };
  const largar = e => {
    if (e.pointerId !== dedo) return;
    dedo = null;
    px = py = 0;
    ler_direcional();
  };
  base.addEventListener("pointerdown", e => {
    if (dedo !== null) return;
    dedo = e.pointerId;
    base.setPointerCapture(dedo);
    guiar(e);
  });
  base.addEventListener("pointermove", e => { if (e.pointerId === dedo) guiar(e); });
  for (const fim of ["pointerup", "pointercancel", "lostpointercapture"]) base.addEventListener(fim, largar);

  // o mesmo botao corre a pe e puxa o freio de mao ao volante
  for (const [nome, texto, bits] of [["t-forca", "Correr", SHIFT | ESPACO], ["t-porta", "Entrar", E], ["t-rua", "Pôr na rua", R], ["t-acelera", "Acelerar", W], ["t-freia", "Freio e ré", S]]) {
    const b = criar(nome, texto, pai);
    b.addEventListener("pointerdown", e => { b.setPointerCapture(e.pointerId); apertar(e.pointerId, bits); });
    for (const fim of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(fim, e => seguras.delete(e.pointerId));
  }
  criar("t-pausa", "Pausa", pai).addEventListener("click", menu.pausar);
  criar("t-fps", "FPS", pai).addEventListener("click", () => document.getElementById("painel").toggleAttribute("hidden"));

  // o primeiro dedo no cenario gira a camera
  let olho = null, ax = 0, ay = 0;
  lona.addEventListener("pointerdown", e => {
    if (olho !== null || e.pointerType === "mouse") return;
    [olho, ax, ay] = [e.pointerId, e.clientX, e.clientY];
    lona.setPointerCapture(olho);
  });
  lona.addEventListener("pointermove", e => {
    if (e.pointerId !== olho) return;
    mx += (e.clientX - ax) * GIRO;
    my += (e.clientY - ay) * GIRO;
    [ax, ay] = [e.clientX, e.clientY];
  });
  for (const fim of ["pointerup", "pointercancel", "lostpointercapture"]) lona.addEventListener(fim, e => { if (e.pointerId === olho) olho = null; });
  addEventListener("contextmenu", e => e.preventDefault());

  return {
    /** Volante gradual, de -1 a 1. */
    get timao() { return timao; },
    ler(mover) {
      let bits = tocadas | rumo;
      for (const b of seguras.values()) bits |= b;
      mover(mx, my);
      tocadas = mx = my = 0;
      return bits;
    },
    soltar() {
      seguras.clear();
      tocadas = rumo = mx = my = 0;
      dedo = olho = null;
      px = py = 0;
      ler_direcional();
    },
    /** 0 a pe, 1 junto de uma porta, 2 ao volante. */
    situar(codigo) {
      if (codigo === lugar) return;
      lugar = pai.dataset.lugar = codigo;
      ler_direcional();
      document.getElementById("t-forca").textContent = codigo === 2 ? "Freio de mão" : "Correr";
      document.getElementById("t-porta").textContent = codigo === 2 ? "Sair" : "Entrar";
    },
  };
}
