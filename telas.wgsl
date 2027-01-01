// Passes de tela cheia: oclusao de ambiente, ceu e a imagem final.

@group(1) @binding(0) var fundo: texture_depth_multisampled_2d;
@group(1) @binding(1) var oclusao: texture_2d<f32>;

/// Distancia ao longo da vista; o ceu fica muito longe.
fn distancia(c: vec2i) -> f32 {
  let limite = vec2i(textureDimensions(fundo)) - 1;
  return u.sol_direcao.w / max(textureLoad(fundo, clamp(c, vec2i(0), limite), 0), 0.000001);
}

fn lugar(c: vec2i, z: f32) -> vec3f {
  let ndc = (vec2f(c) + 0.5) / vec2f(textureDimensions(fundo)) * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
  return raio(ndc) * z;
}

const ALCANCE = 1.3;
const AMOSTRAS = 14;

// Metade da resolucao: quanto do entorno proximo tapa a luz do ceu em cada ponto.
@fragment
fn ocluir(t: Tela) -> @location(0) vec4f {
  let c = vec2i(t.em.xy) * 2;
  let z = distancia(c);
  if (z > 160.0) { return vec4f(1.0); }
  let p = lugar(c, z);
  // a normal sai da profundidade, pelo vizinho mais parecido de cada lado
  let e = distancia(c - vec2i(1, 0)); let d = distancia(c + vec2i(1, 0));
  let s = distancia(c - vec2i(0, 1)); let b = distancia(c + vec2i(0, 1));
  let dx = select(lugar(c + vec2i(1, 0), d) - p, p - lugar(c - vec2i(1, 0), e), abs(e - z) < abs(d - z));
  let dy = select(lugar(c + vec2i(0, 1), b) - p, p - lugar(c - vec2i(0, 1), s), abs(s - z) < abs(b - z));
  let n = normalize(cross(dy, dx));

  let altura = f32(textureDimensions(fundo).y);
  let raio_em_pontos = clamp(ALCANCE / z * altura * 0.5 / length(u.cima.xyz), 4.0, altura * 0.22);
  let giro = 6.2831853 * fract(52.9829189 * fract(dot(floor(t.em.xy) % 4.0, vec2f(0.06711056, 0.00583715) * 37.0)));
  var soma = 0.0;
  for (var k = 0; k < AMOSTRAS; k++) {
    let r = (f32(k) + 0.6) / f32(AMOSTRAS);
    let a = giro + f32(k) * 2.3999632;
    let q = c + vec2i(vec2f(cos(a), sin(a)) * r * r * raio_em_pontos + vec2f(cos(a), sin(a)) * 1.5);
    let v = lugar(q, distancia(q)) - p;
    let vv = dot(v, v);
    let perto = max(1.0 - vv / (ALCANCE * ALCANCE), 0.0);
    soma += perto * perto * max(dot(v, n) - 0.004 * z - 0.01, 0.0) / (sqrt(vv) + 0.02);
  }
  return vec4f(clamp(1.0 - 3.6 * soma / f32(AMOSTRAS), 0.0, 1.0));
}

// Volta a resolucao cheia, misturando so vizinhos a mesma distancia.
@fragment
fn alisar(t: Tela) -> @location(0) vec4f {
  let c = vec2i(t.em.xy);
  let z = distancia(c);
  let limite = vec2i(textureDimensions(oclusao)) - 1;
  let meio = (t.em.xy - 1.0) * 0.5;
  let base = vec2i(floor(meio)) - 1;
  var soma = 0.0;
  var peso = 0.0001;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let q = clamp(base + vec2i(i, j), vec2i(0), limite);
      let w = 1.0 / (0.02 + abs(distancia(q * 2) - z) / z * 6.0);
      soma += w * textureLoad(oclusao, q, 0).r;
      peso += w;
    }
  }
  return vec4f(soma / peso);
}

fn ruido(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(sorteio(i), sorteio(i + vec2f(1.0, 0.0)), s.x), mix(sorteio(i + vec2f(0.0, 1.0)), sorteio(i + 1.0), s.x), s.y);
}

fn nuvens(p: vec2f) -> f32 {
  var q = p;
  var soma = 0.0;
  var peso = 0.5;
  for (var k = 0; k < select(6, 4, LEVE); k++) {
    soma += peso * ruido(q);
    q = mat2x2f(1.6, 1.2, -1.2, 1.6) * q + 7.3;
    peso *= 0.5;
  }
  return soma;
}

// Aparece onde nada foi desenhado.
@fragment
fn pintar_ceu(t: Tela) -> @location(0) vec4f {
  let d = normalize(raio(t.ndc));
  let s = u.sol_direcao.xyz;
  var c = ceu(d);
  if (d.y > 0.01) {
    let onde = d.xz / (d.y + 0.12) * 1.5 + vec2f(u.olho.w * 0.004, 3.0);
    let cheio = nuvens(onde);
    let cobre = smoothstep(0.50, 0.78, cheio) * smoothstep(0.02, 0.22, d.y);
    // o lado da nuvem voltado para o sol e mais claro
    let sombra = clamp((cheio - nuvens(onde + s.xz * 0.12)) * 2.5 + 0.55, 0.0, 1.0);
    let branca = mix(vec3f(0.52, 0.57, 0.66), vec3f(1.45, 1.34, 1.18), sombra);
    c = mix(c, branca, cobre * 0.80);
  }
  c += u.sol_cor.rgb * 9.0 * smoothstep(0.99985, 0.99996, dot(d, s));
  return vec4f(entregar(c), 1.0);
}

@group(1) @binding(2) var cena: texture_multisampled_2d<f32>;

// As quatro amostras de cada ponto sao reveladas antes da media: a borda contra o ceu claro continua lisa.
@fragment
fn finalizar(t: Tela) -> @location(0) vec4f {
  let c = vec2i(t.em.xy);
  var soma = vec3f(0.0);
  for (var k = 0; k < 4; k++) { soma += revelar(textureLoad(cena, c, k).rgb * u.sol_cor.a); }
  // um grao de ruido menor que um tom evita degraus no ceu
  let grao = (sorteio(t.em.xy) - 0.5) / 255.0;
  let cor = soma * 0.25;
  return vec4f(max(cor + grao * max(sqrt(cor), vec3f(0.05)), vec3f(0.0)), 1.0);
}
