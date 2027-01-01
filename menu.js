// Tela inicial, pausa e ajustes. Aqui so se escolhe a tela; o que para e o que anda e decidido no Blood, pelo modo enviado em cada quadro.
import { deitar, TEM_DEDOS } from "./toque.js";

export const JOGANDO = 0, INICIO = 1, PAUSADO = 2;

const GUARDADO = "quarteirao.ajustes";
// num celular, a tela tem mais pontos do que a placa da conta de pintar
const PADRAO = { volume: 90, mouse: 100, resolucao: TEM_DEDOS ? 50 : 100, visual: TEM_DEDOS ? 1 : 0 };
const pegar = id => document.getElementById(id);

function lerAjustes() {
  try {
    const lido = JSON.parse(localStorage.getItem(GUARDADO)) ?? {};
    return Object.fromEntries(Object.entries(PADRAO).map(([k, v]) => [k, Number.isFinite(lido[k]) ? lido[k] : v]));
  } catch {
    return { ...PADRAO };
  }
}

const frases = [];
let fim = 0;
function mostrarDica() {
  const dica = pegar("dica"), proxima = frases.shift();
  dica.hidden = !proxima;
  fim = proxima ? setTimeout(mostrarDica, proxima.segundos * 1000) : 0;
  if (proxima) dica.textContent = proxima.texto;
}
/** Uma frase curta na tela, por alguns segundos. Com outra ja na tela, espera a vez; `agora` passa na frente. */
export function dizer(texto, segundos = 6, agora = false) {
  frases[agora ? "unshift" : "push"]({ texto, segundos });
  if (agora) clearTimeout(fim);
  if (agora || !fim) mostrarDica();
}
function calar() {
  frases.length = 0;
  clearTimeout(fim);
  mostrarDica();
}

/** `direto` pula a tela inicial (enderecos com um ponto de vista exato). `aoTrocar` roda a cada troca de tela. */
export function abrirMenu(lona, direto, aoTrocar) {
  const menu = pegar("menu"), jogar = pegar("jogar"), ajustes = lerAjustes();
  let modo = direto ? JOGANDO : INICIO, pronto = false, jogou = false;
  menu.hidden = direto;

  for (const id of Object.keys(PADRAO)) {
    const campo = pegar(id), valor = campo.parentElement.querySelector("output");
    const mostrar = () => { if (valor) valor.textContent = `${ajustes[id]}%`; };
    campo.value = ajustes[id];
    // um valor guardado que nao existe mais na lista
    if (!campo.value) campo.value = ajustes[id] = PADRAO[id];
    mostrar();
    campo.addEventListener("input", () => {
      ajustes[id] = Number(campo.value);
      mostrar();
      try { localStorage.setItem(GUARDADO, JSON.stringify(ajustes)); } catch { /* sem armazenamento, vale ate fechar */ }
    });
  }

  let mudouVisual = () => {};
  pegar("visual").addEventListener("input", () => mudouVisual());
  pegar("medir").addEventListener("click", () => location.assign(`${location.pathname}?medir`));

  let avisado = false;
  const avisarMouse = () => {
    if (!avisado) dizer("O navegador não prendeu o mouse. Arraste para olhar em volta, ou clique na rua.");
    avisado = true;
  };

  /** Prende o mouse. Logo depois do Esc o navegador recusa por cerca de um segundo: tenta mais uma vez. */
  async function prender(tentativas = 2) {
    if (TEM_DEDOS || modo !== JOGANDO || document.pointerLockElement === lona) return;
    try {
      await lona.requestPointerLock();
    } catch {
      if (tentativas > 1) setTimeout(prender, 1300, tentativas - 1);
      else if (modo === JOGANDO) avisarMouse();
    }
  }

  function trocar(novo) {
    if (novo === modo) return;
    modo = novo;
    menu.hidden = novo === JOGANDO;
    if (novo === JOGANDO) {
      document.activeElement?.blur();
      if (!jogou) dizer(TEM_DEDOS ? "O carro vermelho está à sua esquerda. Chegue perto de uma porta e toque em Entrar. Qualquer carro parado serve."
        : "O carro vermelho está à sua esquerda. Chegue perto de uma porta e aperte E. Qualquer carro parado serve.");
      if (TEM_DEDOS) deitar();
      prender();
      jogou = true;
    } else {
      calar();
      pegar("placa").textContent = "Pausa";
      pegar("lema").hidden = true;
      pegar("inicio").hidden = false;
      jogar.textContent = "Continuar";
      menu.scrollTop = 0;
      document.exitPointerLock?.();
      jogar.focus({ focusVisible: false });
    }
    aoTrocar(modo);
  }
  const pausar = () => { if (modo === JOGANDO && pronto) trocar(PAUSADO); };

  jogar.addEventListener("click", () => trocar(JOGANDO));
  pegar("inicio").addEventListener("click", () => location.assign(location.pathname));
  pegar("cheia").addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { pegar("cheia").textContent = document.fullscreenElement ? "Sair da tela cheia" : "Tela cheia"; });
  if (!document.fullscreenEnabled) pegar("cheia").hidden = true;

  lona.addEventListener("click", () => prender(1));
  addEventListener("keydown", e => {
    if (e.repeat || (e.code !== "Escape" && e.code !== "KeyP")) return;
    if (modo === JOGANDO) pausar();
    else if (modo === PAUSADO) trocar(JOGANDO);
  });
  // com o mouse preso, o Esc nao chega como tecla: so solta o mouse
  let preso = false;
  document.addEventListener("pointerlockchange", () => {
    const agora = document.pointerLockElement === lona;
    if (preso && !agora) pausar();
    preso = agora;
  });
  addEventListener("blur", pausar);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pausar(); });

  return {
    ajustes,
    get modo() { return modo; },
    pausar,
    aoMudarVisual(f) { mudouVisual = f; },
    /** Tudo carregado e o primeiro quadro na tela. */
    liberar() {
      pronto = true;
      jogar.disabled = false;
      if (modo !== INICIO) return;
      jogar.textContent = "Jogar";
      jogar.focus({ focusVisible: false });
    },
  };
}
