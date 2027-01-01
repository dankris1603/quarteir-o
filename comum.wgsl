// O que todos os passes usam: uniformes, ceu e ruido. Vem antes de cada um dos outros arquivos.
// Os structs seguem docs/contrato.md.

struct Farol {
  em: vec4f,          // xyz, alcance em metros
  rumo: vec4f,        // para onde aponta, intensidade
}

struct Uniformes {
  visao_projecao: mat4x4f,
  olho: vec4f,        // xyz, tempo em s
  sol_direcao: vec4f, // ate o sol; w: plano proximo da camera
  sol_cor: vec4f,     // rgb, exposicao
  ceu: vec4f,         // luz do ceu aberto; w: densidade da neblina
  chao: vec4f,        // luz rebatida pela rua e pelas fachadas
  jogo: vec4f,
  frente: vec4f,
  direita: vec4f,     // do meio da tela a borda direita
  cima: vec4f,        // do meio da tela a borda de cima
  cidade: vec4f,      // meia largura e meio comprimento do quarteirao, rua, fundo das quadras vizinhas
  cortes: vec4f,      // ate onde vai cada cascata; w: lado do mapa
  pontos: vec4f,      // tamanho do ponto de cada cascata, em metros
  cascatas: array<mat4x4f, 3>,
  trechos: array<vec4f, 4>, // comandos das cascatas, discos e, em [2].x, quantos farois
  farois: array<Farol, 10>,
}

@group(0) @binding(0) var<uniform> u: Uniformes;

const PI = 3.14159265;

struct Tela { @builtin(position) em: vec4f, @location(0) ndc: vec2f }

// Um triangulo que cobre a tela, no infinito.
@vertex
fn tela_cheia(@builtin(vertex_index) k: u32) -> Tela {
  let p = vec2f(f32((k << 1u) & 2u), f32(k & 2u)) * 2.0 - 1.0;
  return Tela(vec4f(p, 0.0, 1.0), p);
}

fn raio(ndc: vec2f) -> vec3f { return u.frente.xyz + u.direita.xyz * ndc.x + u.cima.xyz * ndc.y; }

fn sorteio(c: vec2f) -> f32 {
  var q = fract(vec3f(c.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Azul que clareia no horizonte, com o halo do sol. Sem disco nem nuvens: serve tambem a neblina e aos reflexos.
fn ceu(d: vec3f) -> vec3f {
  if (LEVE) { return ceu_leve(d); }
  let alto = max(d.y, 0.0);
  let perto_do_sol = max(dot(d, u.sol_direcao.xyz), 0.0);
  let quente = u.sol_cor.rgb / u.sol_cor.r;
  let horizonte = mix(vec3f(0.62, 0.72, 0.86), vec3f(1.05, 0.88, 0.66), 0.20 + 0.55 * perto_do_sol * perto_do_sol);
  var c = mix(horizonte, vec3f(0.105, 0.235, 0.56), pow(alto, 0.42));
  c += quente * (0.30 * pow(perto_do_sol, 6.0) * (1.0 - alto * 0.5) + 0.9 * pow(perto_do_sol, 90.0));
  return c;
}

// O mesmo ceu sem potencias; o halo miudo em volta do sol fica de fora.
fn ceu_leve(d: vec3f) -> vec3f {
  let alto = max(d.y, 0.0);
  let p = max(dot(d, u.sol_direcao.xyz), 0.0);
  let p2 = p * p;
  let horizonte = mix(vec3f(0.62, 0.72, 0.86), vec3f(1.05, 0.88, 0.66), 0.20 + 0.55 * p2);
  return mix(horizonte, vec3f(0.105, 0.235, 0.56), sqrt(alto) * (1.09 - 0.09 * alto)) + u.sol_cor.rgb / u.sol_cor.r * (0.30 * p2 * p2 * p2 * (1.0 - alto * 0.5));
}

// AgX (Troy Sobotka), na aproximacao polinomial de Benjamin Wrensch, com um pouco mais de contraste e cor.
fn revelar(cor: vec3f) -> vec3f {
  let entra = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let sai = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  let x = clamp((log2(max(entra * cor, vec3f(0.0000001))) + 12.47393) / 16.5, vec3f(0.0), vec3f(1.0));
  let x2 = x * x;
  let x4 = x2 * x2;
  var c = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  c = max(c, vec3f(0.0));
  if (LEVE) {
    // as duas potencias, aproximadas
    c = c * mix(sqrt(c), c, 0.24);
    c = clamp(sai * mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, 1.30), vec3f(0.0), vec3f(1.0));
    return c * c * (0.64 + 0.36 * c);
  }
  c = pow(c, vec3f(1.62));
  let cinza = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = sai * mix(vec3f(cinza), c, 1.30);
  return pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(2.2));
}

// O modo leve, para celular: um passe so, sem oclusao em tela, com a imagem ja revelada. Escolhido ao montar os tubos.
override LEVE: bool = false;

fn entregar(cor: vec3f) -> vec3f {
  if (LEVE) { return revelar(cor * u.sol_cor.a); }
  return cor;
}
