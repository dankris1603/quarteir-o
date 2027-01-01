// Toca o que o Blood manda: vozes continuas (motores, pneus, rolamento, cidade) e sons curtos. Tudo e sintetizado aqui, sem arquivos.
// O layout de `sons` esta em docs/contrato.md. Que som tocar, com que volume e de que lado, e decidido no Blood.
import { dizer } from "./menu.js";

const VOZES = 8, EM_ECOS = 33;

/** Ruido branco de alguns segundos, repetido sem emenda audivel. */
function ruido(ctx, segundos = 3) {
  const b = ctx.createBuffer(1, ctx.sampleRate * segundos, ctx.sampleRate), d = b.getChannelData(0);
  let x = 1;
  for (let k = 0; k < d.length; k++) {
    x = Math.imul(x, 1664525) + 1013904223 | 0;
    d[k] = x / 2147483648;
  }
  return b;
}

/** Um ciclo inteiro de um V8, com explosoes desiguais: o oitavo harmonico manda (oito explosoes por ciclo), os vizinhos dao o ronco. */
function ondaDeMotor(ctx) {
  const n = 128, real = new Float32Array(n), imag = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    const forte = k % 8 === 0 ? 1 : k % 4 === 0 ? 0.45 : k % 2 === 0 ? 0.18 : 0.07;
    const fase = Math.sin(k * 12.9898) * 43758.5453 % 6.2832;
    const a = forte / Math.pow(Math.max(k, 8) / 8, 0.75);
    real[k] = a * Math.cos(fase);
    imag[k] = a * Math.sin(fase);
  }
  return ctx.createPeriodicWave(real, imag);
}

const ligar = (...nos) => nos.reduce((a, b) => (a.connect(b), b));

/** Monta a mesa de som num contexto e devolve `tocar(sons)`, para chamar a cada quadro, e `volume(v)`, de 0 a 1. */
export function montarSom(ctx) {
  const saida = ctx.createGain(), limite = ctx.createDynamicsCompressor(), final = ctx.createGain();
  saida.gain.value = 0.9;
  limite.threshold.value = -16;
  limite.ratio.value = 14;
  limite.attack.value = 0.001;
  // o compressor devolve volume sozinho: o ganho final deixa folga para o pior caso, com tudo tocando junto
  final.gain.value = 0.62;
  ligar(saida, limite, final, ctx.destination);
  const branco = ruido(ctx), onda = ondaDeMotor(ctx);
  const ganho = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filtro = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const chiado = () => { const n = ctx.createBufferSource(); n.buffer = branco; n.loop = true; n.start(0, Math.random() * 2); return n; };
  /** Leva um parametro ao valor novo sem estalo. */
  const levar = (p, v, t = 0.04) => p.setTargetAtTime(v, ctx.currentTime, t);

  function motor() {
    const osc = ctx.createOscillator(), sopro = ganho(0.10), passa = filtro("lowpass", 300, 0.9), volume = ganho(0), lado = ctx.createStereoPanner();
    osc.setPeriodicWave(onda);
    osc.frequency.value = 7;
    const aperta = ctx.createWaveShaper();
    aperta.curve = Float32Array.from({ length: 257 }, (_, k) => Math.tanh((k / 128 - 1) * 2.2));
    ligar(osc, aperta, passa, volume, lado, saida);
    ligar(chiado(), filtro("bandpass", 420, 0.8), sopro, passa);
    osc.start();
    return (f, v, pan, claro) => {
      levar(osc.frequency, Math.max(f, 1));
      levar(passa.frequency, 240 + 8 * f + 1500 * claro);
      levar(sopro.gain, 0.05 + 0.25 * claro);
      levar(volume.gain, v * 0.55);
      levar(lado.pan, pan);
    };
  }

  /** Dois filtros estreitos sobre ruido, com tremor: borracha no paralelepipedo. */
  function pneus() {
    const fonte = chiado(), a = filtro("bandpass", 700, 9), b = filtro("bandpass", 1130, 12), raspa = filtro("bandpass", 1900, 0.6);
    const volume = ganho(0), lado = ctx.createStereoPanner(), treme = ctx.createOscillator(), fundo = ganho(35);
    treme.frequency.value = 23;
    ligar(treme, fundo, a.detune);
    fundo.connect(b.detune);
    treme.start();
    ligar(fonte, a, ganho(3.2), volume);
    ligar(fonte, b, ganho(2.2), volume);
    ligar(fonte, raspa, ganho(0.35), volume);
    ligar(volume, lado, saida);
    return (f, v, pan) => {
      levar(a.frequency, f);
      levar(b.frequency, f * 1.62);
      levar(volume.gain, v, 0.03);
      levar(lado.pan, pan);
    };
  }

  function rolamento() {
    const passa = filtro("lowpass", 200), volume = ganho(0);
    ligar(chiado(), passa, volume, saida);
    return (_f, v, _pan, claro) => {
      levar(passa.frequency, 140 + 900 * claro);
      levar(volume.gain, v, 0.08);
    };
  }

  /** Rumor grave que vai e vem devagar, com um fio de ar por cima. */
  function cidade() {
    const volume = ganho(0), onda = ctx.createOscillator(), vai = ganho(0.25), corpo = ganho(1);
    onda.frequency.value = 0.07;
    ligar(onda, vai, corpo.gain);
    onda.start();
    ligar(chiado(), filtro("lowpass", 190), ganho(2.4), corpo);
    ligar(chiado(), filtro("bandpass", 900, 0.4), ganho(0.22), corpo);
    ligar(corpo, volume, saida);
    return (_f, v) => levar(volume.gain, v, 0.5);
  }

  const vozes = [motor(), motor(), motor(), motor(), pneus(), rolamento(), cidade()];

  /** Sobe na hora e cai em `dura` segundos; devolve o no onde ligar a fonte. */
  function curto(v, pan, dura, ataque = 0.002) {
    const t = ctx.currentTime, g = ganho(0), p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    ligar(g, p, saida);
    return g;
  }
  function sopro(tipo, f, q, v, pan, dura) {
    const n = chiado();
    ligar(n, filtro(tipo, f, q), curto(v, pan, dura));
    n.stop(ctx.currentTime + dura);
  }
  function nota(type, de, ate, v, pan, dura, ataque) {
    const n = ctx.createOscillator(), t = ctx.currentTime;
    n.type = type;
    n.frequency.setValueAtTime(de, t);
    n.frequency.exponentialRampToValueAtTime(ate, t + dura);
    n.connect(curto(v, pan, dura, ataque));
    n.start();
    n.stop(t + dura);
  }
  const estalos = {
    // batida: baque grave, lata que ressoa e cacos
    1(v, pan, tom) {
      nota("sine", 120, 38, v * 1.1, pan, 0.32);
      sopro("lowpass", 900, 0.7, v * 1.2, pan, 0.22);
      for (const f of [310, 523, 847, 1290]) nota("triangle", f * (0.9 + 0.2 * tom), f * 0.86, v * 0.16, pan, 0.28 + 60 / f);
      if (v > 0.35) sopro("highpass", 4200, 0.7, v * 0.35, pan, 0.55);
    },
    2(v, pan, tom) { sopro("bandpass", 320 + 260 * tom, 1.1, v * 1.3, pan, 0.075); },
    3(v, pan) {
      nota("sine", 150, 62, v * 0.6, pan, 0.12);
      sopro("bandpass", 1500, 1.2, v * 0.5, pan, 0.05);
    },
    // buzina: duas notas juntas, abafadas
    4(v, pan, tom) {
      const t = ctx.currentTime, g = curto(v * 0.30, pan, 0.75, 0.02), f = filtro("lowpass", 1700, 0.8);
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * 0.30, t + 0.02);
      g.gain.setValueAtTime(v * 0.30, t + 0.48);
      g.gain.linearRampToValueAtTime(0, t + 0.56);
      f.connect(g);
      for (const h of [349, 440]) {
        const n = ctx.createOscillator();
        n.type = "sawtooth";
        n.frequency.value = h * (0.88 + 0.24 * tom);
        n.connect(f);
        n.start();
        n.stop(t + 0.6);
      }
    },
  };

  // ao quadrado, metade do controle soa como metade do volume
  const volume = v => levar(final.gain, 0.62 * v * v);
  const tocar = sons => {
    vozes.forEach((voz, k) => voz(...sons.subarray(k * 4, k * 4 + 4)));
    for (let k = 0; k < sons[VOZES * 4]; k++) {
      const [tipo, v, pan, tom] = sons.subarray(EM_ECOS + k * 4, EM_ECOS + k * 4 + 4);
      estalos[tipo]?.(v, pan, tom);
    }
  };
  return { tocar, volume };
}

/** Monta o som ja no carregamento, porque criar tudo leva mais que um quadro; ele acorda no primeiro clique ou tecla, como o
 *  navegador exige. `M` cala; aba escondida tambem. */
export function abrirSom() {
  let ctx, mesa, mudo = false, tocou = false;
  try {
    ctx = new AudioContext();
    mesa = montarSom(ctx);
  } catch (e) {
    console.warn(`Sem som: ${e.message}`);
    return { acertar() {}, tocar() {} };
  }
  const acertar = () => tocou && (mudo || document.hidden ? ctx.suspend() : ctx.resume());
  const acordar = () => {
    tocou = true;
    acertar();
  };
  addEventListener("pointerdown", acordar);
  addEventListener("keydown", e => {
    if (e.code === "KeyM" && !e.repeat) {
      mudo = !mudo;
      dizer(mudo ? "Som desligado" : "Som ligado", 2, true);
    }
    acordar();
  });
  document.addEventListener("visibilitychange", acertar);
  return {
    acertar,
    tocar(sons, volume) {
      if (ctx.state !== "running") return;
      mesa.volume(volume);
      mesa.tocar(sons);
    },
  };
}
