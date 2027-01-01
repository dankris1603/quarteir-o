// Desenha as pecas com PBR: sol com sombras, luz de ceu e de rebatida, texturas e reflexos da cidade.

struct Instancia {
  linha0: vec4f,
  linha1: vec4f,
  linha2: vec4f,
  tom: vec4f,        // rgb e w; o que pintam depende do jeito do material
}

struct Material {
  cor: vec3f,
  rugosidade: f32,
  metal: f32,
  emissao: f32,
  jeito: f32,
  textura: f32,
}

@group(0) @binding(1) var<storage, read> instancias: array<Instancia>;
@group(0) @binding(2) var<storage, read> materiais: array<Material>;

@group(1) @binding(0) var mapa: texture_depth_2d_array;
@group(1) @binding(1) var comparar: sampler_comparison;
@group(1) @binding(2) var oclusao: texture_2d<f32>;
@group(1) @binding(3) var relevos: texture_2d_array<f32>;
@group(1) @binding(4) var cores: texture_2d_array<f32>;
@group(1) @binding(5) var amostrador: sampler;
@group(1) @binding(6) var fundo_da_cena: texture_depth_multisampled_2d;
@group(1) @binding(7) var mapa_movel: texture_depth_2d; // so no modo leve: carros e pessoas

// Para medir no aparelho: a cor lisa mostra quanto custa o material.
override CHAPADO: bool = false;

// jeitos do material: docs/formato-modelos.md
const TINTA = 1.0;
const LUZ = 2.0;
const PELE = 3.0;
const LENTE = 4.0;
const VIDRACA = 6.0;
const CAIXILHO = 7.0;
const FOLHA = 8.0;
const FAROL = 9.0;

struct Saida {
  @builtin(position) @invariant tela: vec4f,
  @location(0) mundo: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) tom: vec4f,
  @location(4) @interpolate(flat) material: u32,
  @location(5) @interpolate(flat) origem: vec3f,
  @location(6) @interpolate(flat) eixo: vec3f,
}

fn no_mundo(q: Instancia, posicao: vec3f) -> vec3f {
  let p = vec4f(posicao, 1.0);
  return vec3f(dot(q.linha0, p), dot(q.linha1, p), dot(q.linha2, p));
}

@vertex
fn vertice(
  @builtin(instance_index) k: u32,
  @location(0) posicao: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) material: u32,
) -> Saida {
  let q = instancias[k];
  var s: Saida;
  s.mundo = no_mundo(q, posicao);
  // cofatores: a normal continua certa quando a peca e esticada de um lado so
  s.normal = vec3f(dot(cross(q.linha1.xyz, q.linha2.xyz), normal),
                   dot(cross(q.linha2.xyz, q.linha0.xyz), normal),
                   dot(cross(q.linha0.xyz, q.linha1.xyz), normal));
  s.uv = uv;
  s.tom = q.tom;
  s.material = material;
  s.origem = vec3f(q.linha0.w, q.linha1.w, q.linha2.w);
  s.eixo = vec3f(q.linha0.x, q.linha1.x, q.linha2.x);
  s.tela = u.visao_projecao * vec4f(s.mundo, 1.0);
  return s;
}

// So a profundidade, com a mesma conta de `vertice`.
@vertex
fn profundidade(@builtin(instance_index) k: u32, @location(0) posicao: vec3f) -> @builtin(position) @invariant vec4f {
  return u.visao_projecao * vec4f(no_mundo(instancias[k], posicao), 1.0);
}

@fragment
fn sem_cor() -> @location(0) vec4f { return vec4f(0.0); }

override CASCATA: u32 = 0u;

@vertex
fn sombrear(@builtin(instance_index) k: u32, @location(0) posicao: vec3f) -> @builtin(position) vec4f {
  return u.cascatas[CASCATA] * vec4f(no_mundo(instancias[k], posicao), 1.0);
}

// ---- sombra do sol

fn na_cascata(k: u32, p: vec3f, n: vec3f) -> f32 {
  let ponto = u.pontos[k];
  // sai um pouco da superficie, para ela nao fazer sombra em si mesma
  let inclinada = 1.0 - max(dot(n, u.sol_direcao.xyz), 0.0);
  let q = u.cascatas[k] * vec4f(p + n * ponto * (0.6 + 2.2 * inclinada) + u.sol_direcao.xyz * 0.004, 1.0);
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  // a primeira cascata tem pontos miudos: abre mais o filtro, para a borda ter a mesma maciez
  let largo = clamp(0.032 / ponto, 1.0, 2.2) / u.cortes.w;
  var soma = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let peso = f32((2 - abs(i)) * (2 - abs(j)));
      soma += peso * textureSampleCompareLevel(mapa, comparar, uv + vec2f(f32(i), f32(j)) * largo, k, q.z);
    }
  }
  return soma / 16.0;
}

// Modo leve: a cidade parada num mapa so, desenhado uma vez, e o que se move num mapa pequeno em volta da camera.
fn sombra_leve(p: vec3f, n: vec3f) -> f32 {
  let inclinada = 1.0 - max(dot(n, u.sol_direcao.xyz), 0.0);
  let q = vec4f(p + n * u.pontos.x * (0.8 + 2.2 * inclinada) + u.sol_direcao.xyz * 0.02, 1.0);
  let a = u.cascatas[0] * q;
  let uv = a.xy * vec2f(0.5, -0.5) + 0.5;
  let d = 0.6 / u.cortes.w;
  var luz = 0.5 * (textureSampleCompareLevel(mapa, comparar, uv + vec2f(d, 0.4 * d), 0, a.z) + textureSampleCompareLevel(mapa, comparar, uv - vec2f(d, 0.4 * d), 0, a.z));
  let b = u.cascatas[1] * q;
  if (luz > 0.0 && max(abs(b.x), abs(b.y)) < 0.98) { luz = min(luz, textureSampleCompareLevel(mapa_movel, comparar, b.xy * vec2f(0.5, -0.5) + 0.5, b.z)); }
  return luz;
}

fn sombra(p: vec3f, n: vec3f) -> f32 {
  if (LEVE) { return sombra_leve(p, n); }
  let z = dot(p - u.olho.xyz, u.frente.xyz);
  if (z > u.cortes.z) { return 1.0; }
  var k = 0u;
  if (z > u.cortes.x) { k = 1u; }
  if (z > u.cortes.y) { k = 2u; }
  let aqui = na_cascata(k, p, n);
  let troca = smoothstep(0.88, 1.0, z / u.cortes[k]);
  if (troca == 0.0) { return aqui; }
  if (k == 2u) { return mix(aqui, 1.0, troca); }
  return mix(aqui, na_cascata(k + 1u, p, n), troca);
}

// ---- a cidade em volta, simplificada

const ALTURA_MEDIA = 21.0;
const ALTURA_DAS_CASAS = 13.0;

// Quanto do ceu se ve entre as duas fileiras de predios de uma rua: (para cima, para a parede).
fn fresta(fora: f32, meia: f32, h: f32) -> vec2f {
  let a = max(meia + fora, 0.05);
  let b = max(meia - fora, 0.05);
  let l = 2.0 * meia;
  return vec2f(0.5 * (a / sqrt(a * a + h * h) + b / sqrt(b * b + h * h)), 0.5 * (1.0 - h / sqrt(h * h + l * l)) + 0.06);
}

// O bairro residencial repete a planta do centro mais a leste, com a coluna de quadras entre os dois em comum.
fn no_quarteirao(x: f32) -> f32 { return select(x, x - 2.0 * u.cidade.x - 2.0 * u.cidade.z - u.cidade.w, x > u.cidade.x + u.cidade.z + u.cidade.w * 0.5); }

// Quanto do ceu se ve de uma parede e do chao, neste lugar: (parede, chao).
fn aberturas(p: vec3f) -> vec2f {
  // no bairro as casas sao mais baixas que os predios
  let media = select(ALTURA_MEDIA, ALTURA_DAS_CASAS, p.x > u.cidade.x + u.cidade.z + u.cidade.w);
  let h = max(media - p.y, 0.0);
  let meia = u.cidade.z * 0.5;
  let fx = abs(no_quarteirao(p.x)) - u.cidade.x - meia;
  let fz = abs(p.z) - u.cidade.y - meia;
  let x = fresta(fx, meia, h) * step(abs(fx), meia + 0.8);
  let z = fresta(fz, meia, h) * step(abs(fz), meia + 0.8);
  let v = max(1.0 - (1.0 - x) * (1.0 - z), vec2f(0.25 * (1.0 - h / media) + 0.10));
  return v.yx;
}

fn abertura(v: vec2f, n: vec3f) -> f32 { return mix(v.x, v.y, max(n.y, 0.0)) * (1.0 + min(n.y, 0.0)); }

// Modo leve: em vez de procurar o predio, supoe uma fachada a meia rua de distancia.
fn cidade_leve(p: vec3f, r: vec3f) -> vec3f {
  let h = p.y + r.y / max(length(r.xz), 0.05) * 13.0;
  let andar = abs(fract((h - 5.0) / 3.9) - 0.48);
  let parede = vec3f(0.42, 0.34, 0.27) * mix(0.45, 1.0, smoothstep(0.24, 0.36, andar)) * (mix(u.chao.rgb, u.ceu.rgb, 0.5) * 0.75 + u.sol_cor.rgb * 0.10 * max(-dot(r, u.sol_direcao.xyz), 0.0));
  let baixo = mix(vec3f(0.17, 0.16, 0.15), parede, smoothstep(-0.6, 0.4, h));
  return mix(baixo, ceu(r), smoothstep(18.0, 24.0, h));
}

// O que um raio encontra: os predios das nove quadras, como caixas com janelas, a rua ou o ceu.
fn cidade(aqui: vec3f, r: vec3f) -> vec3f {
  if (LEVE) { return cidade_leve(aqui, r); }
  let p = vec3f(no_quarteirao(aqui.x), aqui.yz);
  let bairro = p.x != aqui.x;
  let inv = 1.0 / (r + vec3f(0.00001));
  var melhor = 400.0;
  var cor = ceu(r);
  if (r.y < -0.001) {
    let t = -p.y * inv.y;
    let q = p + r * t;
    cor = mix(vec3f(0.17, 0.16, 0.15), cor, clamp(t / 260.0, 0.0, 1.0));
    melhor = t;
  }
  for (var i = -1; i <= 1; i++) {
    for (var j = -1; j <= 1; j++) {
      let meio = vec2f(f32(i), f32(j)) * (u.cidade.xy + u.cidade.z + u.cidade.w * 0.5);
      let lado = select(vec2f(u.cidade.w * 0.5), u.cidade.xy, vec2(i, j) == vec2(0));
      let a = (meio - lado - p.xz) * inv.xz;
      let b = (meio + lado - p.xz) * inv.xz;
      let entra = min(a, b);
      let sai = max(a, b);
      let t = max(entra.x, entra.y);
      if (t < 0.0 || t > min(sai.x, sai.y) || t >= melhor) { continue; }
      let q = p + r * t;
      let em_x = entra.x > entra.y;
      let ao_longo = select(q.x, q.z, em_x);
      let lote = floor(ao_longo / 9.5) + f32(i * 17 + j * 5) + select(40.0, 0.0, em_x);
      let sorte = sorteio(vec2f(lote, 3.0));
      let topo = select(17.0 + 10.0 * sorte, 12.0 + 4.0 * step(0.68, sorte), bairro && i >= 0);
      if (q.y > topo) { continue; }
      let normal = select(vec3f(0.0, 0.0, -sign(r.z)), vec3f(-sign(r.x), 0.0, 0.0), em_x);
      let nl = dot(normal, u.sol_direcao.xyz);
      // o predio do outro lado da rua faz sombra ate uma altura
      let borda = ALTURA_MEDIA - u.cidade.z * u.sol_direcao.y / max(nl, 0.01);
      let sol = max(nl, 0.0) * smoothstep(borda - 1.0, borda + 1.0, q.y);
      let parede = mix(vec3f(0.30, 0.13, 0.08), vec3f(0.52, 0.48, 0.40), step(0.42, sorteio(vec2f(lote, 9.0))));
      let vao = abs(fract(vec2f(ao_longo / 2.4, (q.y - 5.0) / 3.9)) - vec2f(0.5, 0.48));
      let janela = (1.0 - smoothstep(0.24, 0.34, vao.x)) * (1.0 - smoothstep(0.27, 0.36, vao.y));
      melhor = t;
      cor = parede * mix(1.0, 0.32, janela) * (u.sol_cor.rgb * sol / PI + mix(u.chao.rgb, u.ceu.rgb, 0.5) * 0.75);
    }
  }
  return cor;
}

// ---- superficie

struct Superficie {
  base: vec3f,
  rugosidade: f32,
  normal: vec3f,
  cavidade: f32,
  luz: vec3f,       // o que sai por conta propria: lampadas e o interior atras da vidraca
  verniz: f32,
}

var<private> LADOS: array<f32, 10> = array<f32, 10>(3.12, 3.0, 2.1, 2.4, 4.0, 1.5, 1.0, 1.0, 1.6, 2.6);
var<private> CAIXILHOS: array<vec3f, 8> = array<vec3f, 8>(
  vec3f(0.030, 0.075, 0.055), vec3f(0.022, 0.022, 0.024), vec3f(0.120, 0.028, 0.024), vec3f(0.024, 0.042, 0.075),
  vec3f(0.095, 0.062, 0.040), vec3f(0.460, 0.430, 0.360), vec3f(0.130, 0.160, 0.170), vec3f(0.050, 0.050, 0.046));

// O comodo atras do vidro, por paralaxe: paredes, teto e, as vezes, cortina ou persiana. Muda em cada janela.
fn vidraca(s: Saida, n: vec3f, v: vec3f, q: ptr<function, Superficie>) {
  let loja = s.origem.y < 1.0 && s.tom.w < 64.0;
  let x = s.uv.x;
  let y = 1.0 - s.uv.y;
  let lado = select(0.0, 1.0, x > 0.0);
  let quem = vec2f(dot(s.origem, vec3f(3.1, 1.7, 5.3)), 0.0);
  let sorte = sorteio(quem + 1.0);
  let folha = sorteio(quem + vec2f(7.0 + lado * 3.0, 5.0));
  let r = vec3f(dot(-v, normalize(s.eixo)), -v.y, max(dot(v, n), 0.02));
  let alto = select(3.55, 4.3, loja);
  let fundo = select(3.6, 5.5, loja);
  let t = vec3f((select(-1.2, 1.2, r.x > 0.0) - x) / (r.x + select(-0.0001, 0.0001, r.x > 0.0)), (select(0.0, alto, r.y > 0.0) - y) / (r.y + select(-0.0001, 0.0001, r.y > 0.0)), fundo / r.z);
  let d = min(t.x, min(t.y, t.z));
  let h = vec3f(x, y, 0.0) + r * d;
  var parede = mix(vec3f(0.52, 0.47, 0.38), vec3f(0.36, 0.40, 0.42), sorte);
  if (d == t.y) { parede = select(vec3f(0.16, 0.10, 0.06), vec3f(0.62), r.y > 0.0); }
  else if (loja) {
    // prateleiras com caixas
    let c = vec2f(select(h.x, h.z, d == t.x) * 4.0, h.y * 2.2);
    if (h.y < 2.7 && fract(c.y) > 0.14) {
      let b = sorteio(floor(c) + quem);
      parede = mix(parede * 0.45, mix(vec3f(0.42, 0.30, 0.20), vec3f(0.24, 0.33, 0.38), fract(b * 7.0)) * (0.35 + b), step(0.42, b));
    }
  }
  // luz do dia que entra pela janela, e lampadas acesas em algumas
  let acesa = select(step(0.80, sorte) * 0.34, 0.20 + 0.42 * sorte * sorte, loja);
  let lampada = vec3f(1.0, 0.80, 0.56) * acesa * (0.45 + 0.55 * h.y / alto);
  var dentro = parede * (u.ceu.rgb * 0.32 * exp(-h.z * 0.7) + lampada);
  (*q).base = vec3f(0.0);
  if (!loja) {
    let ate = mix(3.25, 0.95, folha * folha * 1.1);
    let persiana = sorteio(quem + 11.0);
    let dobra = 0.80 + 0.20 * sin(x * 58.0);
    let cortina = persiana > 0.72 && abs(abs(x) - 0.47) > 0.20 + 0.10 * folha;
    if ((persiana < 0.52 && y > ate) || cortina) {
      (*q).base = select(vec3f(0.46, 0.43, 0.35), vec3f(0.40, 0.38, 0.35) * dobra, cortina) * (0.7 + 0.3 * sorte);
      dentro *= 0.0;
    }
  }
  (*q).luz = dentro;
  if (LEVE) { return; }
  // vidro antigo: cada folha um pouco torta, com ondas
  let torto = vec2f(folha - 0.5, sorteio(quem + vec2f(lado, 23.0)) - 0.5) * 0.014 + vec2f(sin(y * 5.1 + x * 2.0 + folha * 9.0), sin(x * 6.3 + folha * 5.0)) * 0.0016;
  (*q).normal = normalize(n + normalize(s.eixo) * torto.x + vec3f(0.0, torto.y, 0.0));
}

// Modo leve: um nivel so, entre o do lado curto e o do comprido, sem filtro anisotropico.
fn tirar(t: texture_2d_array<f32>, c: vec2f, camada: u32, cx: vec2f, cy: vec2f) -> vec4f {
  if (LEVE) {
    let a = dot(cx, cx) + 1e-12;
    let b = dot(cy, cy) + 1e-12;
    return textureSampleLevel(t, amostrador, c, camada, 10.0 + 0.125 * log2(a * b) + 0.25 * log2(max(a, b)));
  }
  return textureSampleGrad(t, amostrador, c, camada, cx, cy);
}

fn superficie(m: Material, s: Saida, n: vec3f, v: vec3f, dx: vec3f, dy: vec3f) -> Superficie {
  var q = Superficie(m.cor, m.rugosidade, n, 1.0, m.cor * m.emissao, 0.0);
  var desenho = m.textura;
  if (desenho == 8.0) { desenho = s.tom.w % 8.0; }
  if (m.jeito == TINTA || m.jeito == FOLHA) { q.base *= s.tom.rgb; }
  if (m.jeito == TINTA && m.rugosidade < 0.3) { q.verniz = 1.0; }
  // w do carro: lanternas abaixo de 2, farois acesos nos dois de cima
  if (m.jeito == LUZ) { q.luz *= s.tom.w % 2.0; }
  if (m.jeito == FAROL) { q.luz *= mix(0.02, 1.0, step(2.0, s.tom.w)); }
  if (m.jeito == PELE) { q.base = mix(vec3f(0.105, 0.048, 0.027), vec3f(0.66, 0.40, 0.28), s.tom.w); }
  if (m.jeito == CAIXILHO) { q.base = CAIXILHOS[u32(s.tom.w / 8.0) % 8u]; }
  if (m.jeito == LENTE) {
    q.luz *= s.tom.rgb * s.tom.w;
    q.base *= s.tom.rgb * (0.12 + 0.88 * s.tom.w);
  }
  if (m.jeito == VIDRACA) { vidraca(s, n, v, &q); }
  if (desenho < 0.5) { return q; }

  // o plano da face, em metros do mundo
  let a = abs(n);
  var c = s.mundo.xy; var cx = dx.xy; var cy = dy.xy;
  var ex = vec3f(1.0, 0.0, 0.0); var ey = vec3f(0.0, 1.0, 0.0);
  if (a.y > a.x && a.y > a.z) { c = s.mundo.xz; cx = dx.xz; cy = dy.xz; ey = vec3f(0.0, 0.0, 1.0); }
  else if (a.x > a.z) { c = s.mundo.zy; cx = dx.zy; cy = dy.zy; ex = vec3f(0.0, 0.0, 1.0); }
  let faixa = desenho == 6.0 && m.textura == 8.0;
  let camada = select(u32(desenho) - 1u, 0u, faixa);
  let k = 1.0 / LADOS[camada];
  let r = tirar(relevos, c * k, camada, cx * k, cy * k);
  let cor = tirar(cores, c * k, camada, cx * k, cy * k).rgb * 2.0;
  let inclina = (r.xy * 2.0 - 1.0) * select(1.0, 0.45, faixa);
  q.normal = normalize(n - ex * inclina.x - ey * inclina.y);
  q.cavidade = r.z;
  q.rugosidade = clamp(m.rugosidade * select(r.w * 1.5, r.w * 1.25, camada == 0u), 0.08, 1.0);

  // manchas largas quebram a repeticao
  let larga = tirar(cores, c / 23.0, 7u, cx / 23.0, cy / 23.0).rgb * 2.0;
  var media = larga.zxy;
  if (!LEVE) { media = textureSampleGrad(cores, amostrador, c.yx / 7.3, 7u, cx.yx / 7.3, cy.yx / 7.3).rgb * 2.0; }
  if (faixa) {
    // tinta gasta: some nas juntas e onde os pneus passam
    let gasta = smoothstep(0.34, 0.62, r.z * 0.45 + media.y * 0.42 + larga.z * 0.12);
    q.base = mix(vec3f(0.135) * cor, q.base * (0.80 + 0.2 * cor), gasta);
    q.rugosidade = mix(q.rugosidade, 0.62, gasta);
    return q;
  }
  q.base *= cor;
  if (a.y > 0.7) {
    q.base *= 0.68 + 0.30 * larga.x + 0.34 * media.y;
    q.rugosidade = clamp(q.rugosidade + (larga.y - 0.5) * 0.25, 0.08, 1.0);
    // fuligem sobre molduras e peitoris
    if (s.mundo.y > 1.0) { q.base *= 0.72; }
  } else {
    // agua escorrida: riscos compridos na vertical
    var risco = 0.0;
    if (!LEVE) { risco = textureSampleGrad(cores, amostrador, vec2f(c.x / 3.1, c.y / 31.0), 7u, cx * vec2f(0.32, 0.032), cy * vec2f(0.32, 0.032)).g * 2.0; }
    let pe = exp(-max(s.mundo.y - 0.15, 0.0) * 1.7);
    q.base *= (0.80 + 0.28 * larga.x) * mix(1.0, 0.66, smoothstep(0.52, 0.80, risco)) * (1.0 - pe * (0.18 + 0.42 * media.y * 0.8));
    q.rugosidade = clamp(q.rugosidade + pe * 0.2, 0.08, 1.0);
  }
  return q;
}

// ---- luz

fn fresnel(f0: vec3f, vh: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - vh, 5.0); }

// GGX com visibilidade de Smith correlacionada.
fn brilho(n: vec3f, v: vec3f, l: vec3f, a2: f32, f0: vec3f) -> vec3f {
  let h = normalize(v + l);
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 0.0001);
  let nh = max(dot(n, h), 0.0);
  let d = nh * nh * (a2 - 1.0) + 1.0;
  let distribuicao = a2 / (PI * d * d);
  let visivel = 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 0.0001);
  return fresnel(f0, max(dot(v, h), 0.0)) * distribuicao * visivel;
}

fn neblina(cor: vec3f, p: vec3f) -> vec3f {
  let d = p - u.olho.xyz;
  let longe = length(d);
  let r = d / max(longe, 0.001);
  let quanto = 1.0 - exp(-u.ceu.w * longe * exp(-max(p.y, 0.0) * 0.012));
  return mix(cor, ceu(normalize(vec3f(r.x, max(r.y, 0.0), r.z))), quanto);
}

// Os farois dos carros: um facho largo e baixo, cortado acima da linha do horizonte. Sem sombra propria.
fn farois(p: vec3f, n: vec3f, v: vec3f, difusa: vec3f, f0: vec3f, a2: f32) -> vec3f {
  var soma = vec3f(0.0);
  for (var k = 0u; k < u32(u.trechos[2].x); k++) {
    let f = u.farois[k];
    let d = p - f.em.xyz;
    let d2 = dot(d, d);
    if (d2 > f.em.w * f.em.w) { continue; }
    let longe = sqrt(d2);
    let r = d / max(longe, 0.01);
    let facho = smoothstep(0.80, 0.985, dot(r, f.rumo.xyz)) * (1.0 - smoothstep(0.0, 0.10, r.y));
    if (facho <= 0.0) { continue; }
    let some = 1.0 - d2 / (f.em.w * f.em.w);
    let luz = vec3f(1.0, 0.86, 0.62) * f.rumo.w * facho * some * some / (4.0 + d2 * 0.22);
    // aspero no minimo e com teto: de longe, cada quina de pedra viraria um ponto branco
    // o chao recebe a luz rasante: um pouco dela conta como espalhada pelas pedras
    if (LEVE) { soma += difusa / PI * luz * max(dot(n, -r) * 0.85 + 0.15, 0.0); continue; }
    soma += (difusa / PI + min(brilho(n, v, -r, max(a2, 0.08), f0) * 0.4, vec3f(0.6))) * luz * max(dot(n, -r) * 0.85 + 0.15, 0.0);
  }
  return soma;
}

struct Luz { cor: vec3f, borda: f32 }

fn iluminar(s: Saida, geometrica: vec3f, ao: f32) -> Luz {
  // derivadas so valem em fluxo uniforme: ficam aqui em cima
  let dx = dpdx(s.mundo);
  let dy = dpdy(s.mundo);
  let curva_x = dpdx(geometrica);
  let curva_y = dpdy(geometrica);
  let m = materiais[s.material];
  let v = normalize(u.olho.xyz - s.mundo);
  let l = u.sol_direcao.xyz;
  let q = superficie(m, s, geometrica, v, dx, dy);
  let n = q.normal;
  let nv = max(dot(n, v), 0.001);
  let f0 = mix(vec3f(0.04), q.base, m.metal);
  let difusa = q.base * (1.0 - m.metal);
  // superficie curva demais para o tamanho do ponto: alarga o brilho em vez de cintilar
  let torta = min(0.5 * (dot(curva_x, curva_x) + dot(curva_y, curva_y)), 0.18);
  let a = q.rugosidade * q.rugosidade;
  let a2 = clamp(a * a + torta, 0.000004, 1.0);

  let de_frente = dot(geometrica, l);
  let nl = max(dot(n, l), 0.0) * smoothstep(-0.05, 0.05, de_frente);
  var direta = vec3f(0.0);
  if (nl > 0.0 || m.jeito == FOLHA) {
    let luz = u.sol_cor.rgb * sombra(s.mundo, geometrica);
    let f = fresnel(f0, max(dot(v, normalize(v + l)), 0.0));
    direta = (1.0 - f) * difusa / PI * q.cavidade * luz * nl;
    // no leve, parede e chao asperos ficam sem o brilho do sol, que mal se ve neles
    if (!LEVE || q.rugosidade < 0.5) { direta += brilho(n, v, l, a2, f0) * luz * nl; }
    if (!LEVE && q.verniz > 0.0) { direta += brilho(n, v, l, 0.00015 + torta, vec3f(0.04)) * luz * nl; }
    // folha contra a luz: o sol atravessa e sai mais verde
    if (m.jeito == FOLHA) { direta += difusa * vec3f(0.95, 1.15, 0.35) / PI * luz * (0.55 * max(-dot(n, l), 0.0) + 0.12); }
  }

  let vao = aberturas(s.mundo);
  let aberto = abertura(vao, n);
  let tapado = min(ao, q.cavidade);
  let ambiente = mix(u.chao.rgb, u.ceu.rgb * 1.75, aberto) * (0.52 + 0.48 * max(aberto, 0.4));
  let reflexo = reflect(-v, n);
  let lisa = 1.0 - smoothstep(0.12, 0.55, q.rugosidade);
  let geral = mix(u.chao.rgb, u.ceu.rgb * 1.4, smoothstep(-0.3, 0.9, reflexo.y) * vao.y);
  var refletida = geral;
  var nitida = vec3f(0.0);
  // no leve so as janelas dos predios refletem a rua; carros e o resto ficam com a luz geral do ceu
  if (LEVE) {
    nitida = geral;
    if (m.jeito == VIDRACA) { nitida = cidade(s.mundo, reflexo); }
  } else if (lisa > 0.0 || q.verniz > 0.0) {
    nitida = cidade(s.mundo + geometrica * 0.6, reflexo);
    refletida = mix(geral, nitida, lisa);
  }
  let borda = f0 + (max(vec3f(1.0 - q.rugosidade), f0) - f0) * pow(1.0 - nv, 5.0);
  let espelho = clamp(pow(nv + tapado, 1.0 + 3.0 * (1.0 - q.rugosidade)) - 1.0 + tapado, 0.0, 1.0);
  var cor = direta + difusa * ambiente * tapado + refletida * borda * espelho + q.luz;
  if (!LEVE && q.verniz > 0.0) {
    let f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    cor = mix(cor, nitida * espelho, f);
  }
  cor += farois(s.mundo, n, v, difusa, f0, a2) * tapado;
  if (m.jeito == VIDRACA) {
    // duas faces de vidro refletem perto do dobro
    let f = 0.075 + 0.925 * pow(1.0 - nv, 5.0);
    cor = direta + (difusa * ambiente * tapado + q.luz) * (1.0 - f) + nitida * f;
  }
  return Luz(cor, borda.g);
}

@fragment
fn fragmento(s: Saida) -> @location(0) vec4f {
  if (CHAPADO) { return vec4f(materiais[s.material].cor * (0.6 + 0.4 * normalize(s.normal).y), 1.0); }
  var ao = 1.0;
  if (!LEVE) { ao = textureLoad(oclusao, vec2i(s.tela.xy), 0).r; }
  return vec4f(entregar(neblina(iluminar(s, normalize(s.normal), ao).cor, s.mundo)), 1.0);
}

// Vidros dos carros: vistos dos dois lados e mais opacos quanto mais refletem.
@fragment
fn translucido(s: Saida, @builtin(front_facing) frente: bool) -> @location(0) vec4f {
  let n = normalize(s.normal);
  let q = iluminar(s, select(-n, n, frente), 1.0);
  let cobre = clamp(0.30 + q.borda, 0.0, 1.0);
  // o reflexo soma inteiro; so a cor do vidro e atenuada
  return vec4f(entregar(neblina(q.cor / cobre, s.mundo)), cobre);
}

// ---- poeira, vapor e brilho das luzes: discos de frente para a camera

struct Disco {
  @builtin(position) tela: vec4f,
  @location(0) lugar: vec2f,
  @location(1) mundo: vec3f,
  @location(2) @interpolate(flat) tom: vec4f,
  @location(3) @interpolate(flat) meio: vec3f,
  @location(4) @interpolate(flat) jeito: vec3f, // giro, tipo, tamanho
}

@vertex
fn disco(@builtin(vertex_index) canto: u32, @builtin(instance_index) k: u32) -> Disco {
  let q = instancias[k];
  let c = vec2f(f32(canto & 1u), f32(canto >> 1u)) * 2.0 - 1.0;
  var s: Disco;
  s.lugar = c;
  s.meio = q.linha0.xyz;
  s.mundo = q.linha0.xyz + (normalize(u.direita.xyz) * c.x + normalize(u.cima.xyz) * c.y) * q.linha0.w;
  s.tom = q.linha1;
  s.jeito = vec3f(q.linha2.xy, q.linha0.w);
  s.tela = u.visao_projecao * vec4f(s.mundo, 1.0);
  return s;
}

@fragment
fn fumaca(s: Disco) -> @location(0) vec4f {
  let r = length(s.lugar);
  let co = cos(s.jeito.x);
  let si = sin(s.jeito.x);
  let g = vec2f(s.lugar.x * co - s.lugar.y * si, s.lugar.x * si + s.lugar.y * co);
  // chumacos: a mesma mancha das paredes, girada em cada grao
  let mancha = textureSample(cores, amostrador, g * 0.11 + s.jeito.x, 7u).g * 2.0;
  // no modo leve a profundidade nao volta da placa: a poeira corta seco no chao
  var atras = 100000.0;
  if (!LEVE) { atras = u.sol_direcao.w / max(textureLoad(fundo_da_cena, vec2i(s.tela.xy), 0), 0.000001); }
  let z = dot(s.mundo - u.olho.xyz, u.frente.xyz);
  let longe = length(s.mundo - u.olho.xyz);
  let some = exp(-u.ceu.w * longe);
  if (s.jeito.y > 0.5) {
    let brilha = pow(max(1.0 - r, 0.0), 3.0) + 0.5 * exp(-r * r * 60.0);
    return vec4f(entregar(s.tom.rgb * s.tom.w * brilha * some * smoothstep(-0.25, 0.05, atras - z)), 0.0);
  }
  let cobre = s.tom.w * smoothstep(1.0, 0.15, r + (1.0 - mancha) * 0.35) * smoothstep(0.0, 0.35, atras - z) * smoothstep(0.3, 1.2, z);
  if (cobre < 0.002) { discard; }
  let l = u.sol_direcao.xyz;
  let para = max(dot(normalize(s.mundo - u.olho.xyz), l), 0.0);
  // contra o sol a poeira acende
  let sol = u.sol_cor.rgb * sombra(s.meio, l) * (0.16 + 0.30 * pow(para, 4.0));
  let cor = s.tom.rgb * (sol + mix(u.chao.rgb, u.ceu.rgb * 1.75, 0.6) * 0.6);
  return vec4f(entregar(neblina(cor, s.mundo)) * cobre, cobre);
}
