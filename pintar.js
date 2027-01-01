// Os dois jeitos de pintar o quadro que o Blood escreveu: o completo, do computador, e o leve, do celular.
const VERTICE = 36;
const PROFUNDIDADE = "depth32float";
const CENA = "rgba16float";
const CASCATAS = 3;
/** Entrada 6 do contrato: que quadro o Blood deve escrever. */
const COMPLETO = 0, LEVE = 1, LEVE_COM_CIDADE = 2;

const forma = (placa, visibility, ...entradas) => placa.createBindGroupLayout({ entries: entradas.map((e, binding) => ({ binding, visibility, ...e })).filter(e => !e.vazia) });
const agrupar = (placa, layout, ...recursos) => placa.createBindGroup({ layout, entries: recursos.map((resource, binding) => ({ binding, resource })).filter(e => e.resource) });

/** O que os dois jeitos dividem: shaders, layouts, amostradores e os dados das pecas. */
export function preparar(placa, codigos, buffers, texturas, formatoVista) {
  const { VERTEX, FRAGMENT } = GPUShaderStage, T = GPUTextureUsage;
  const fundoLido = { texture: { sampleType: "depth", multisampled: true } };
  const fPecas = forma(placa, VERTEX | FRAGMENT, { buffer: { type: "uniform" } }, { buffer: { type: "read-only-storage" } }, { buffer: { type: "read-only-storage" } });
  const fMateria = forma(placa, FRAGMENT, { texture: { sampleType: "depth", viewDimension: "2d-array" } }, { sampler: { type: "comparison" } }, { texture: {} },
    { texture: { viewDimension: "2d-array" } }, { texture: { viewDimension: "2d-array" } }, { sampler: {} }, fundoLido, { texture: { sampleType: "depth" } });
  const nova = (size, format, sampleCount = 1) => placa.createTexture({ size, format, sampleCount, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
  return {
    placa, formatoVista, fundoLido, fPecas, fMateria, nova, texturas,
    mCena: placa.createShaderModule({ code: codigos.comum + codigos.cena }),
    mTelas: placa.createShaderModule({ code: codigos.comum + codigos.telas }),
    grupo: agrupar(placa, fPecas, ...[buffers.uniformes, buffers.instancias, buffers.materiais].map(buffer => ({ buffer }))),
    vertices: buffers.vertices, indices: buffers.indices,
    comparador: placa.createSampler({ compare: "less", magFilter: "linear", minFilter: "linear" }),
    amostrador: placa.createSampler({ addressModeU: "repeat", addressModeV: "repeat", magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8 }),
    // ocupam o lugar do que um dos jeitos nao usa
    nada: { fundo: nova([1, 1], PROFUNDIDADE, 4).createView(), mapa: nova([1, 1], PROFUNDIDADE).createView(), oclusao: nova([1, 1], "r8unorm").createView() },
  };
}

/** Fabrica de tubos com o numero de amostras, o formato de cor e as constantes de um dos jeitos. */
function oficina(o, amostras, cor, constants) {
  const { placa } = o, multisample = { count: amostras };
  const caminho = (...bindGroupLayouts) => placa.createPipelineLayout({ bindGroupLayouts });
  const atributos = [["float32x3", 0], ["float32x3", 12], ["float32x2", 24], ["uint32", 32]].map(([format, offset], shaderLocation) => ({ shaderLocation, offset, format }));
  const triangulos = { topology: "triangle-list", frontFace: "ccw" };
  const pecas = (entryPoint, campos, resto) => placa.createRenderPipelineAsync({
    vertex: { module: o.mCena, entryPoint, buffers: [{ arrayStride: VERTICE, attributes: atributos.slice(0, campos) }], constants: resto.constants },
    primitive: { ...triangulos, cullMode: resto.cullMode ?? "back" },
    layout: resto.layout, fragment: resto.fragment, multisample: resto.multisample, depthStencil: { format: PROFUNDIDADE, ...resto.fundo },
  });
  const tela = (entryPoint, layout, format, resto = {}) => placa.createRenderPipelineAsync({
    layout, vertex: { module: o.mTelas, entryPoint: "tela_cheia" }, primitive: triangulos, fragment: { module: o.mTelas, entryPoint, targets: [{ format }], constants: { LEVE: constants.LEVE } }, ...resto,
  });
  const pintada = (entryPoint, alvo) => ({ module: o.mCena, entryPoint, targets: [{ format: cor, ...alvo }], constants });
  const mistura = { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" };
  const soma = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
  const comMateria = caminho(o.fPecas, o.fMateria), soPecas = caminho(o.fPecas);
  return {
    caminho, tela,
    /** `comCor`: dentro de um passe que tambem tem cor, sem toca-la. */
    previa: comCor => pecas("profundidade", 1, { layout: soPecas, multisample, fragment: comCor ? { module: o.mCena, entryPoint: "sem_cor", targets: [{ format: cor, writeMask: 0 }] } : undefined, fundo: { depthWriteEnabled: true, depthCompare: "greater" } }),
    /** Sem o passe previo, e o proprio desenho que escreve a profundidade. */
    opaco: previa => pecas("vertice", 4, { layout: comMateria, multisample, fragment: pintada("fragmento"), fundo: { depthWriteEnabled: !previa, depthCompare: previa ? "equal" : "greater" } }),
    vidro: () => pecas("vertice", 4, { layout: comMateria, multisample, cullMode: "none", fragment: pintada("translucido", { blend: { color: mistura, alpha: mistura } }),
      fundo: { depthWriteEnabled: false, depthCompare: "greater" } }),
    ceu: () => tela("pintar_ceu", soPecas, cor, { multisample, depthStencil: { format: PROFUNDIDADE, depthWriteEnabled: false, depthCompare: "equal" } }),
    // a cor ja vem multiplicada pelo quanto cobre: fumaca tapa, brilho so soma
    disco: () => placa.createRenderPipelineAsync({
      layout: comMateria, primitive: { topology: "triangle-strip" }, multisample, vertex: { module: o.mCena, entryPoint: "disco" },
      fragment: pintada("fumaca", { blend: { color: soma, alpha: soma } }),
      depthStencil: { format: PROFUNDIDADE, depthWriteEnabled: false, depthCompare: "greater" },
    }),
    sombra: (k, format = PROFUNDIDADE) => pecas("sombrear", 1, { layout: soPecas, cullMode: "none", constants: { CASCATA: k },
      fundo: { format, depthWriteEnabled: true, depthCompare: "less", depthBias: 2, depthBiasSlopeScale: 1.6 } }),
  };
}

/** Desenha os comandos de `de` ate `ate` com um tubo. */
function desenhar(o, passe, tubo, comandos, de, ate) {
  passe.setPipeline(tubo);
  passe.setBindGroup(0, o.grupo);
  passe.setVertexBuffer(0, o.vertices);
  passe.setIndexBuffer(o.indices, "uint32");
  for (let em = de * 5; em < ate * 5; em += 5) passe.drawIndexed(comandos[em], comandos[em + 1], comandos[em + 2], comandos[em + 3], comandos[em + 4]);
}

function cobrir(o, passe, tubo, extra) {
  passe.setPipeline(tubo);
  passe.setBindGroup(0, o.grupo);
  if (extra) passe.setBindGroup(1, extra);
  passe.draw(3);
}

/** As pecas, o ceu, os vidros e a poeira, num passe ja aberto. */
function pintarCena(o, passe, tubos, v) {
  const opacos = v.uniformes[38], naVista = v.uniformes[39], discos = v.uniformes[119];
  desenhar(o, passe, tubos.opaco, v.comandos, 0, opacos);
  cobrir(o, passe, tubos.ceu);
  if (naVista > opacos) desenhar(o, passe, tubos.vidro, v.comandos, opacos, naVista);
  if (!discos) return;
  passe.setPipeline(tubos.disco);
  passe.setBindGroup(0, o.grupo);
  passe.draw(4, discos, 0, v.uniformes[118]);
}

function sombrear(o, lista, tubo, view, v, k, timestampWrites) {
  const passe = lista.beginRenderPass({ colorAttachments: [], timestampWrites,
    depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store" } });
  const de = v.uniformes[112 + 2 * k];
  desenhar(o, passe, tubo, v.comandos, de, de + v.uniformes[113 + 2 * k]);
  passe.end();
}

/** Tres sombras por quadro, passe previo, oclusao em tela e imagem em HDR revelada no fim. */
export async function abrirCompleto(o, ladoSombra) {
  const { placa, fPecas, fundoLido, nova } = o, AMOSTRAS = 4;
  const { FRAGMENT } = GPUShaderStage, vazia = { vazia: true };
  const fOcluir = forma(placa, FRAGMENT, fundoLido), fAlisar = forma(placa, FRAGMENT, fundoLido, { texture: {} });
  const fFinal = forma(placa, FRAGMENT, vazia, vazia, { texture: { sampleType: "unfilterable-float", multisampled: true } });
  const f = oficina(o, AMOSTRAS, CENA, { LEVE: 0 });
  const [previa, opaco, vidro, ceu, ocluir, alisar, final, disco, ...sombra] = await Promise.all([
    f.previa(false), f.opaco(true), f.vidro(), f.ceu(),
    f.tela("ocluir", f.caminho(fPecas, fOcluir), "r8unorm"),
    f.tela("alisar", f.caminho(fPecas, fAlisar), "r8unorm"),
    f.tela("finalizar", f.caminho(fPecas, fFinal), o.formatoVista),
    f.disco(), ...Array.from({ length: CASCATAS }, (_, k) => f.sombra(k)),
  ]);
  const mapa = nova([ladoSombra, ladoSombra, CASCATAS], PROFUNDIDADE);
  const camadas = Array.from({ length: CASCATAS }, (_, k) => mapa.createView({ dimension: "2d", baseArrayLayer: k, arrayLayerCount: 1 }));
  let alvos = { texturas: [] };
  return {
    pedido: () => COMPLETO,
    redimensionar(l, a) {
      for (const t of alvos.texturas) t.destroy();
      const texturas = [nova([l, a], PROFUNDIDADE, AMOSTRAS), nova([l, a], CENA, AMOSTRAS), nova([Math.ceil(l / 2), Math.ceil(a / 2)], "r8unorm"), nova([l, a], "r8unorm")];
      const [fundo, cena, meia, inteira] = texturas.map(t => t.createView());
      alvos = {
        texturas, fundo, cena, meia, inteira,
        gOcluir: agrupar(placa, fOcluir, fundo), gAlisar: agrupar(placa, fAlisar, fundo, meia), gFinal: agrupar(placa, fFinal, null, null, cena),
        gMateria: agrupar(placa, o.fMateria, mapa.createView({ dimension: "2d-array" }), o.comparador, inteira, ...o.texturas, o.amostrador, fundo, o.nada.mapa),
      };
    },
    pintar(lista, v, saida, relogio) {
      const naTela = (tubo, extra, view, timestampWrites) => {
        const passe = lista.beginRenderPass({ colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }], timestampWrites });
        cobrir(o, passe, tubo, extra);
        passe.end();
      };
      for (let k = 0; k < CASCATAS; k++) sombrear(o, lista, sombra[k], camadas[k], v, k, k ? undefined : relogio.inicio);
      const antes = lista.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: alvos.fundo, depthClearValue: 0, depthLoadOp: "clear", depthStoreOp: "store" } });
      desenhar(o, antes, previa, v.comandos, 0, v.uniformes[38]);
      antes.end();
      naTela(ocluir, alvos.gOcluir, alvos.meia);
      naTela(alisar, alvos.gAlisar, alvos.inteira);
      const passe = lista.beginRenderPass({
        colorAttachments: [{ view: alvos.cena, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }],
        // so leitura: a poeira tambem consulta esta profundidade, para nao cortar seco no chao
        depthStencilAttachment: { view: alvos.fundo, depthReadOnly: true },
      });
      passe.setBindGroup(1, alvos.gMateria);
      pintarCena(o, passe, { opaco, vidro, ceu, disco }, v);
      passe.end();
      naTela(final, alvos.gFinal, saida, relogio.fim);
    },
    fechar() { for (const t of [...alvos.texturas, mapa]) t.destroy(); },
  };
}

/**
 * Sombra da cidade desenhada uma vez, sombra pequena do que se move, e a imagem num passe so, que nao sai da memoria
 * propria da placa do celular. Sem passe previo: num Mali Bifrost ele dobrava o tempo do quadro. `amostras`, `comPrevia` e `chapado` existem para medir (medir.js).
 */
export async function abrirLeve(o, ladoCidade, ladoMovel, { amostras = 4, comPrevia = false, chapado = false } = {}) {
  const { placa, nova } = o, SOMBRA = "depth16unorm";
  const f = oficina(o, amostras, o.formatoVista, { LEVE: 1, CHAPADO: chapado ? 1 : 0 });
  const [previa, opaco, vidro, ceu, disco, ...sombra] = await Promise.all([
    comPrevia ? f.previa(true) : null, f.opaco(comPrevia), f.vidro(), f.ceu(), f.disco(), f.sombra(0, SOMBRA), f.sombra(1, SOMBRA),
  ]);
  const cidade = nova([ladoCidade, ladoCidade], SOMBRA), movel = nova([ladoMovel, ladoMovel], SOMBRA);
  const vCidade = cidade.createView(), vMovel = movel.createView();
  const gMateria = agrupar(placa, o.fMateria, cidade.createView({ dimension: "2d-array" }), o.comparador, o.nada.oclusao, ...o.texturas, o.amostrador, o.nada.fundo, vMovel);
  let alvos = { texturas: [] }, temCidade = false;
  return {
    pedido: () => temCidade ? LEVE : LEVE_COM_CIDADE,
    redimensionar(l, a) {
      for (const t of alvos.texturas) t.destroy();
      const usage = GPUTextureUsage.RENDER_ATTACHMENT;
      const texturas = [placa.createTexture({ size: [l, a], format: PROFUNDIDADE, sampleCount: amostras, usage })];
      if (amostras > 1) texturas.push(placa.createTexture({ size: [l, a], format: o.formatoVista, sampleCount: amostras, usage }));
      const [fundo, cena] = texturas.map(t => t.createView());
      alvos = { texturas, fundo, cena };
    },
    pintar(lista, v, saida, relogio) {
      if (v.uniformes[113] > 0) {
        sombrear(o, lista, sombra[0], vCidade, v, 0);
        temCidade = true;
      }
      sombrear(o, lista, sombra[1], vMovel, v, 1, relogio.inicio);
      const preto = { clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear" };
      const passe = lista.beginRenderPass({
        colorAttachments: [alvos.cena ? { view: alvos.cena, resolveTarget: saida, ...preto, storeOp: "discard" } : { view: saida, ...preto, storeOp: "store" }],
        depthStencilAttachment: { view: alvos.fundo, depthClearValue: 0, depthLoadOp: "clear", depthStoreOp: "discard" },
        timestampWrites: relogio.fim,
      });
      if (previa) desenhar(o, passe, previa, v.comandos, 0, v.uniformes[38]);
      passe.setBindGroup(1, gMateria);
      pintarCena(o, passe, { opaco, vidro, ceu, disco }, v);
      passe.end();
    },
    fechar() { for (const t of [...alvos.texturas, cidade, movel]) t.destroy(); },
  };
}
