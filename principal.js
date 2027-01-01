// Carrega, envia ao WebGPU o que o Blood escreveu e repassa o tempo. Nenhuma regra de jogo mora aqui.
// O layout dos buffers esta em docs/contrato.md.
import { abrirMenu, dizer, JOGANDO, PAUSADO } from "./menu.js";
import { abrirFolego } from "./folego.js";
import { guardarJogo } from "./semrede.js";
import { abrirMedicao } from "./medir.js";
import { abrirCompleto, abrirLeve, preparar } from "./pintar.js";
import { abrirSom } from "./som.js";
import { abrirToque, TEM_DEDOS } from "./toque.js";

const CONTRATO = 10;
const [CABECALHO, MALHA, MATERIAL, VERTICE] = [32, 64, 32, 36];
const SEMENTE = 7;
/** Tecla fisica -> bit de `teclas` em voo.blood. */
const TECLAS = { KeyW: 1, KeyA: 2, KeyS: 4, KeyD: 8, ShiftLeft: 16, ShiftRight: 16, KeyE: 32, KeyQ: 64, KeyV: 128, KeyR: 256, Space: 512,
  ArrowUp: 1, ArrowLeft: 2, ArrowDown: 4, ArrowRight: 8 };

const lona = document.getElementById("tela");

function avisar(texto) {
  const aviso = document.getElementById("aviso");
  aviso.textContent = texto;
  aviso.hidden = false;
}

/** Teclas e mouse, crus. Um toque mais curto que um quadro tambem conta. Fora do jogo, as teclas ficam com o menu. */
function ouvir(menu, dedos) {
  const seguras = new Set();
  let tocadas = 0, mx = 0, my = 0;
  addEventListener("keydown", e => {
    if (e.code === "F3") {
      e.preventDefault();
      if (!e.repeat) document.getElementById("painel").toggleAttribute("hidden");
      return;
    }
    if (menu.modo !== JOGANDO || !(e.code in TECLAS) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    seguras.add(e.code);
    tocadas |= TECLAS[e.code];
  });
  addEventListener("keyup", e => seguras.delete(e.code));
  addEventListener("blur", () => seguras.clear());
  // sem o mouse preso, arrastar tambem gira a camera
  addEventListener("mousemove", e => {
    if (menu.modo !== JOGANDO || document.pointerLockElement !== lona && !(e.buttons & 1)) return;
    mx += e.movementX;
    my += e.movementY;
  });
  return entradas => {
    if (menu.modo !== JOGANDO) {
      seguras.clear();
      dedos?.soltar();
      tocadas = mx = my = 0;
    }
    let teclas = tocadas | (dedos?.ler((x, y) => { mx += x; my += y; }) ?? 0);
    for (const t of seguras) teclas |= TECLAS[t];
    entradas[2] = mx * menu.ajustes.mouse / 100;
    entradas[3] = my * menu.ajustes.mouse / 100;
    entradas[4] = teclas;
    entradas[5] = menu.modo;
    entradas[7] = dedos?.timao ?? 0;
    tocadas = mx = my = 0;
  };
}

/** Painel do F3: media e 1% de quadros mais lentos dos ultimos 600 quadros. */
function medir() {
  const painel = document.getElementById("painel"), tempos = new Float32Array(600);
  let n = 0;
  return (ms, cpu, linhas) => {
    tempos[n++ % 600] = ms;
    if (painel.hidden || n % 30) return;
    const t = tempos.slice(0, Math.min(n, 600)).sort();
    const media = t.reduce((a, b) => a + b) / t.length;
    const lentos = t.slice(-Math.max(1, Math.floor(t.length / 100)));
    const lento = lentos.reduce((a, b) => a + b) / lentos.length;
    painel.textContent = `${(1000 / media).toFixed(1)} fps   média ${media.toFixed(2)} ms\n`
      + `1% mais lentos ${lento.toFixed(2)} ms (${(1000 / lento).toFixed(1)} fps)\n`
      + `Blood ${cpu.toFixed(2)} ms   ${lona.width} x ${lona.height}\n${linhas()}`;
  };
}

/** Velocimetro e aviso da porta. O que mostrar vem pronto do Blood: velocidade em km/h e um codigo. */
function legendar(dedos) {
  const legenda = document.getElementById("legenda");
  let antes = "", dirigiu = false;
  return (kmh, codigo) => {
    dedos?.situar(codigo);
    if (codigo === 2 && !dirigiu) {
      dirigiu = true;
      dizer(dedos ? "Polegar esquerdo vira, direito acelera e freia." : "W acelera, S freia e dá ré, Espaço puxa o freio de mão. E sai do carro.", 7);
    }
    const texto = codigo === 2 ? `${Math.round(kmh)} km/h` : codigo === 1 && !dedos ? "E: entrar no carro" : "";
    if (texto === antes) return;
    legenda.textContent = antes = texto;
    legenda.hidden = !texto;
  };
}

async function buscar(caminho) {
  const r = await fetch(caminho);
  if (!r.ok) throw new Error(`${caminho}: ${r.status}`);
  return r;
}

async function abrirPlaca() {
  if (!navigator.gpu) throw new Error("Este navegador não oferece WebGPU.");
  const adaptador = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adaptador) throw new Error("O WebGPU existe, mas nenhuma placa de vídeo foi oferecida.");
  // com o relogio da placa, o painel mostra quanto tempo ela leva por quadro
  const placa = await adaptador.requestDevice({ requiredFeatures: ["timestamp-query"].filter(f => adaptador.features.has(f)) });
  placa.lost.then(p => avisar(`A placa de vídeo parou de responder (${p.reason}): ${p.message}`));
  // so o primeiro erro interessa: os seguintes sao eco dele, um por quadro
  placa.addEventListener("uncapturederror", e => {
    console.error(e.error.message);
    avisar(`Erro do WebGPU: ${e.error.message}`);
  }, { once: true });
  return { placa, info: adaptador.info };
}

/** Abre o wasm, entrega os modelos e reserva os buffers do contrato. */
async function abrirMundo(bytesWasm, modelos) {
  const e = (await WebAssembly.instantiate(bytesWasm, {})).instance.exports;
  e.__wasm_call_ctors?.();
  const reservar = bytes => {
    const p = e.blood_alloc(bytes, 16) >>> 0;
    if (!p) throw new Error("Faltou memória no WebAssembly.");
    return p;
  };

  const pm = reservar(44);
  e.qt_medidas(pm, 11);
  const [versao, entradas, uniformes, porInstancia, porComando, maxInstancias, maxComandos, ladoSombra, sons, ladoCidade, ladoMovel] = new Uint32Array(e.memory.buffer, pm, 11);
  if (versao !== CONTRATO) throw new Error(`Contrato ${versao} no wasm, ${CONTRATO} na página. Recompile com build.ps1.`);

  const pa = reservar(modelos.byteLength);
  new Uint8Array(e.memory.buffer, pa, modelos.byteLength).set(new Uint8Array(modelos));
  const chave = e.qt_criar(pa, modelos.byteLength, SEMENTE);
  if (chave === 0n) throw new Error("O Blood recusou modelos.bin.");
  e.blood_free(pa, modelos.byteLength);

  const n = { entradas, uniformes, instancias: maxInstancias * porInstancia, comandos: maxComandos * porComando, sons };
  const pe = reservar(n.entradas * 4), pu = reservar(n.uniformes * 4), pi = reservar(n.instancias * 4), pc = reservar(n.comandos * 4), ps = reservar(n.sons * 4);
  let v = null;
  return {
    n, porInstancia, porComando, ladoSombra, ladoCidade, ladoMovel,
    camera: (...lugar) => e.qt_camera(chave, ...lugar),
    pessoa: (...lugar) => e.qt_pessoa(chave, ...lugar),
    carro: (...lugar) => e.qt_carro(chave, ...lugar),
    quadro: () => e.qt_quadro(chave, pe, n.entradas, pu, n.uniformes, pi, n.instancias, pc, n.comandos) >>> 0,
    som: () => e.qt_som(chave, ps, n.sons),
    /** As views morrem quando a memoria do wasm cresce; refaz quando o buffer muda. */
    vistas() {
      if (v?.memoria !== e.memory.buffer) {
        const memoria = e.memory.buffer;
        v = {
          memoria,
          entradas: new Float32Array(memoria, pe, n.entradas),
          uniformes: new Float32Array(memoria, pu, n.uniformes),
          instancias: new Float32Array(memoria, pi, n.instancias),
          comandos: new Uint32Array(memoria, pc, n.comandos),
          sons: new Float32Array(memoria, ps, n.sons),
        };
      }
      return v;
    },
  };
}

function enviar(placa, dados, uso) {
  const b = placa.createBuffer({ size: dados.byteLength, usage: uso | GPUBufferUsage.COPY_DST });
  placa.queue.writeBuffer(b, 0, dados);
  return b;
}

/** Texturas que se repetem, pintadas pela propria placa ao abrir. No celular tem metade do lado: um quarto da memoria. */
function pintarTexturas(placa, codigo) {
  const LADO = TEM_DEDOS ? 512 : 1024, CAMADAS = 10, NIVEIS = Math.log2(LADO) + 1, U = GPUTextureUsage;
  const modulo = placa.createShaderModule({ code: codigo });
  const tubo = (entryPoint, constants) => placa.createComputePipeline({ layout: "auto", compute: { module: modulo, entryPoint, constants } });
  const pintar = tubo("pintar", { LADO }), reduzir = tubo("reduzir");
  const nova = () => placa.createTexture({ size: [LADO, LADO, CAMADAS], format: "rgba8unorm", mipLevelCount: NIVEIS, usage: U.STORAGE_BINDING | U.TEXTURE_BINDING });
  const texturas = [nova(), nova()];
  const nivel = (textura, k) => textura.createView({ dimension: "2d-array", baseMipLevel: k, mipLevelCount: 1 });
  const lista = placa.createCommandEncoder();
  const passe = lista.beginComputePass();
  const rodar = (tubo, vistas, grupos) => {
    passe.setPipeline(tubo);
    passe.setBindGroup(0, placa.createBindGroup({ layout: tubo.getBindGroupLayout(0), entries: vistas.map((resource, binding) => ({ binding, resource })) }));
    passe.dispatchWorkgroups(grupos, grupos, CAMADAS);
  };
  rodar(pintar, texturas.map(t => nivel(t, 0)), LADO / 8);
  for (const t of texturas) for (let k = 1; k < NIVEIS; k++) rodar(reduzir, [nivel(t, k - 1), nivel(t, k)], Math.ceil((LADO >> k) / 8));
  passe.end();
  placa.queue.submit([lista.finish()]);
  return texturas.map(t => t.createView({ dimension: "2d-array" }));
}

/** Tempo da placa por quadro, do primeiro passe ao ultimo. Sem o recurso, devolve sempre 0. */
function cronometrar(placa) {
  if (!placa.features.has("timestamp-query")) return { inicio: undefined, fim: undefined, copiar() {}, ler() {}, ms: 0 };
  const U = GPUBufferUsage, querySet = placa.createQuerySet({ type: "timestamp", count: 2 });
  const conta = placa.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC });
  const leitura = placa.createBuffer({ size: 16, usage: U.COPY_DST | U.MAP_READ });
  let livre = true, copiou = false;
  return {
    ms: 0,
    inicio: { querySet, beginningOfPassWriteIndex: 0 },
    fim: { querySet, endOfPassWriteIndex: 1 },
    copiar(lista) {
      copiou = livre;
      if (!livre) return;
      lista.resolveQuerySet(querySet, 0, 2, conta, 0);
      lista.copyBufferToBuffer(conta, 0, leitura, 0, 16);
    },
    ler() {
      if (!copiou) return;
      livre = false;
      leitura.mapAsync(GPUMapMode.READ).then(() => {
        const [a, b] = new BigUint64Array(leitura.getMappedRange());
        this.ms = Number(b - a) / 1e6;
        leitura.unmap();
        livre = true;
      }, () => {});
    },
  };
}

async function iniciar() {
  const { placa, info } = await abrirPlaca();
  const texto = caminho => buscar(caminho).then(r => r.text());
  const [bytesWasm, modelos, comum, cena, telas, pintura] = await Promise.all([
    buscar("quarteirao.wasm").then(r => r.arrayBuffer()),
    buscar("modelos.bin").then(r => r.arrayBuffer()),
    texto("comum.wgsl"), texto("cena.wgsl"), texto("telas.wgsl"), texto("texturas.wgsl"),
  ]);
  const mundo = await abrirMundo(bytesWasm, modelos);
  let direto = false;
  // ?camera=x,y,z,giro,alto, ?pessoa=x,z,giro,alto ou ?carro=x,z,giro repetem um ponto de vista exato
  const pedido = new URLSearchParams(location.search);
  for (const [nome, quantos] of [["pessoa", 4], ["carro", 3], ["camera", 5]]) {
    const lugar = pedido.get(nome)?.split(",").map(Number);
    if (lugar?.length === quantos && lugar.every(Number.isFinite)) direto = mundo[nome](...lugar) === 1;
  }
  const som = abrirSom();
  const menu = abrirMenu(lona, direto || pedido.has("medir"), som.acertar);
  const dedos = TEM_DEDOS ? abrirToque(lona, menu) : null;
  if (dedos) guardarJogo(menu);
  const lerEntradas = ouvir(menu, dedos), anotar = medir(), mostrar = legendar(dedos);

  const [malhas, materiais, vertices, indices] = new Uint32Array(modelos, 8, 4);
  const emMateriais = CABECALHO + malhas * MALHA;
  const emVertices = emMateriais + materiais * MATERIAL;
  const emIndices = emVertices + vertices * VERTICE;
  const U = GPUBufferUsage;
  const bMateriais = enviar(placa, new Uint8Array(modelos, emMateriais, materiais * MATERIAL), U.STORAGE);
  const bVertices = enviar(placa, new Uint8Array(modelos, emVertices, vertices * VERTICE), U.VERTEX);
  const bIndices = enviar(placa, new Uint8Array(modelos, emIndices, indices * 4), U.INDEX);
  const bUniformes = placa.createBuffer({ size: mundo.n.uniformes * 4, usage: U.UNIFORM | U.COPY_DST });
  const bInstancias = placa.createBuffer({ size: mundo.n.instancias * 4, usage: U.STORAGE | U.COPY_DST });

  const contexto = lona.getContext("webgpu");
  const formato = navigator.gpu.getPreferredCanvasFormat();
  const formatoVista = `${formato}-srgb`;
  contexto.configure({ device: placa, format: formato, viewFormats: [formatoVista] });

  const o = preparar(placa, { comum, cena, telas }, { uniformes: bUniformes, instancias: bInstancias, materiais: bMateriais, vertices: bVertices, indices: bIndices }, pintarTexturas(placa, pintura), formatoVista);
  const relogio = cronometrar(placa);
  const abrirPintura = leve => leve ? abrirLeve(o, mundo.ladoCidade, mundo.ladoMovel, leve) : abrirCompleto(o, mundo.ladoSombra);

  let pintor = null, medidor = null, folego = null, mudou = true;
  let ultimo = 0;
  /** So troca quando o novo jeito esta pronto; ate la, o jogo segue com o anterior. Vale o ultimo pedido. */
  async function trocarPintura(leve) {
    const vez = ++ultimo, novo = await abrirPintura(leve);
    if (vez !== ultimo) return novo.fechar();
    pintor?.fechar();
    pintor = novo;
    mudou = true;
    folego = leve && !medidor && !pedido.has("medir") ? abrirFolego() : null;
  }
  if (pedido.has("medir")) {
    mundo.carro(40.6, 20, 0);
    medidor = abrirMedicao(prova => trocarPintura(prova.leve), texto => {
      medidor = null;
      avisar(`Medição terminada. Mande uma captura desta tela.\n\n${texto}\n\n${info.vendor} ${info.architecture}   ${navigator.userAgent.match(/Android [^;)]*|Windows NT [\d.]*/)?.[0] ?? ""}   ${navigator.userAgent.match(/Chrome\/\d+/)?.[0] ?? ""}`);
    });
    while (!pintor) await new Promise(r => setTimeout(r, 30));
  } else {
    await trocarPintura(menu.ajustes.visual ? {} : null);
    menu.aoMudarVisual(() => trocarPintura(menu.ajustes.visual ? {} : null));
  }

  /** Refaz o que depende do tamanho da tela. Diz se refez. */
  function ajustar() {
    const escala = devicePixelRatio * menu.ajustes.resolucao / 100 * (medidor?.escala ?? folego?.escala ?? 1);
    const l = Math.max(1, Math.round(lona.clientWidth * escala));
    const a = Math.max(1, Math.round(lona.clientHeight * escala));
    if (!mudou && lona.width === l && lona.height === a) return false;
    mudou = false;
    lona.width = l;
    lona.height = a;
    pintor.redimensionar(l, a);
    return true;
  }

  let antes = performance.now(), parado = false;
  function quadro(agora) {
    requestAnimationFrame(quadro);
    const refez = ajustar();
    const ms = Math.max(0, agora - antes);
    antes = agora;
    // em pausa a imagem nao muda: a placa descansa, a nao ser que a janela mude de tamanho
    const pausa = menu.modo === PAUSADO;
    if (pausa && parado && !refez) return;
    const voltou = parado && !pausa;
    parado = pausa;
    const { entradas } = mundo.vistas();
    entradas[0] = ms / 1000;
    entradas[1] = lona.width / lona.height;
    lerEntradas(entradas);
    entradas[6] = pintor.pedido();
    const inicio = performance.now();
    const comandos = mundo.quadro();
    const cpu = performance.now() - inicio;
    const v = mundo.vistas();
    let instancias = 0, triangulos = 0;
    for (let k = 0; k < comandos; k++) {
      const em = k * mundo.porComando;
      instancias += v.comandos[em + 1];
      triangulos += v.comandos[em] / 3 * v.comandos[em + 1];
    }
    const discos = v.uniformes[119];
    instancias += discos;
    mostrar(v.uniformes[36], menu.modo === JOGANDO ? v.uniformes[37] : 0);
    mundo.som();
    som.tocar(v.sons, menu.ajustes.volume / 100);
    placa.queue.writeBuffer(bUniformes, 0, v.uniformes);
    placa.queue.writeBuffer(bInstancias, 0, v.instancias, 0, instancias * mundo.porInstancia);

    const lista = placa.createCommandEncoder();
    pintor.pintar(lista, v, contexto.getCurrentTexture().createView({ format: formatoVista }), relogio);
    relogio.copiar(lista);
    placa.queue.submit([lista.finish()]);
    relogio.ler();
    if (!voltou && menu.modo === JOGANDO) folego?.anotar(ms);
    medidor?.anotar(ms, cpu, triangulos, `${lona.width} x ${lona.height}`);
    if (!voltou) anotar(ms, cpu, () => `Placa ${relogio.ms.toFixed(2)} ms\n${comandos} comandos   ${instancias} instâncias   ${(triangulos / 1000).toFixed(0)} mil triângulos\n`
      + `câmera ${[...v.uniformes.subarray(16, 19)].map(x => x.toFixed(1)).join("  ")}`);
  }
  requestAnimationFrame(quadro);
  placa.queue.onSubmittedWorkDone().then(() => requestAnimationFrame(() => requestAnimationFrame(menu.liberar)));
  console.info(`WebGPU pronto: ${info.vendor} ${info.architecture} ${info.description}`);
}

iniciar().catch(e => {
  console.error(e);
  document.getElementById("menu").hidden = true;
  avisar(`${e.message}\n\nO jogo precisa de um navegador com WebGPU, como Chrome ou Edge atualizados.`);
});
