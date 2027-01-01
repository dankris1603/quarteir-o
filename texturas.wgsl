// Desenha, uma vez, as texturas que se repetem: relevo (inclinacao, cavidade, rugosidade) e cor (multiplicador; 0,5 e neutro).
// Cada camada cobre LADOS[camada] metros. Tudo se repete sem emenda.

@group(0) @binding(0) var relevo: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(1) var cor: texture_storage_2d_array<rgba8unorm, write>;

override LADO = 1024.0;
var<private> LADOS: array<f32, 10> = array<f32, 10>(3.12, 3.0, 2.1, 2.4, 4.0, 1.5, 1.0, 1.0, 1.6, 2.6);

struct Ponto { alto: f32, cavidade: f32, rugosidade: f32, cor: vec3f }

fn acaso(c: vec2f, n: f32) -> f32 {
  var q = fract(vec3f(c.xyx + n * 17.13) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn resto(a: vec2f, b: vec2f) -> vec2f { return a - b * floor(a / b); }

// Ruido suave que se repete a cada `vezes` celulas.
fn ruido(p: vec2f, vezes: vec2f, n: f32) -> f32 {
  let c = p * vezes;
  let i = floor(c);
  let f = c - i;
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = acaso(resto(i, vezes), n);
  let b = acaso(resto(i + vec2f(1.0, 0.0), vezes), n);
  let d = acaso(resto(i + vec2f(0.0, 1.0), vezes), n);
  let e = acaso(resto(i + 1.0, vezes), n);
  return mix(mix(a, b, s.x), mix(d, e, s.x), s.y);
}

fn nuvem(p: vec2f, vezes: vec2f, n: f32) -> f32 {
  return (ruido(p, vezes, n) * 8.0 + ruido(p, vezes * 2.0, n + 1.0) * 4.0 + ruido(p, vezes * 4.0, n + 2.0) * 2.0 + ruido(p, vezes * 8.0, n + 3.0)) / 15.0;
}

struct Pedaco { borda: f32, dentro: vec2f, qual: vec2f }

// Blocos retangulares em fiadas desencontradas; `borda` em metros, negativa dentro do bloco.
fn blocos(p: vec2f, lado: f32, n: vec2f, meia_junta: f32, canto: f32, deitado: bool) -> Pedaco {
  var c = p * n;
  if (deitado) { c.x += 0.5 * (floor(c.y) % 2.0); } else { c.y += 0.5 * (floor(c.x) % 2.0); }
  let qual = resto(floor(c), n);
  let medida = lado / n;
  let dentro = (fract(c) - 0.5) * medida;
  let sobra = (acaso(qual, 3.0) - 0.5) * meia_junta * 0.8;
  let q = abs(dentro) - (medida * 0.5 - meia_junta - sobra) + canto;
  return Pedaco(length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - canto, dentro, qual);
}

fn pedras(p: vec2f) -> Ponto {
  let torto = (vec2f(ruido(p, vec2f(48.0), 5.0), ruido(p, vec2f(48.0), 6.0)) - 0.5) * 0.004;
  let b = blocos(p + torto, 3.12, vec2f(24.0, 12.0), 0.0045, 0.020, false);
  let topo = smoothstep(0.004, -0.024, b.borda);
  let fino = nuvem(p, vec2f(90.0), 11.0);
  let ladeira = dot(b.dentro, vec2f(acaso(b.qual, 7.0), acaso(b.qual, 8.0)) - 0.5) * 0.07;
  let alto = topo * (0.012 + ladeira + (acaso(b.qual, 9.0) - 0.5) * 0.004) + fino * 0.0032 * topo + (1.0 - topo) * nuvem(p, vec2f(160.0), 15.0) * 0.004;
  let claro = 0.80 + 0.40 * acaso(b.qual, 1.0);
  let tinta = mix(vec3f(0.97, 0.99, 1.04), vec3f(1.07, 1.00, 0.91), acaso(b.qual, 2.0));
  let gasto = 0.86 + 0.28 * fino;
  return Ponto(alto, mix(0.60, 1.0, topo), mix(0.95, 0.46 + 0.20 * fino, topo), mix(vec3f(0.62, 0.56, 0.48), claro * tinta * gasto, smoothstep(0.004, -0.008, b.borda)));
}

fn lajes(p: vec2f) -> Ponto {
  let b = blocos(p, 3.0, vec2f(2.0, 2.0), 0.005, 0.006, false);
  // lajes alinhadas: a fiada nao desencontra
  let q = (abs(fract(p * 2.0) - 0.5) - 0.5) * 1.5;
  let borda = max(q.x, q.y) + 0.005;
  let qual = resto(floor(p * 2.0), vec2f(2.0));
  let topo = smoothstep(0.002, -0.005, borda);
  let grao = nuvem(p, vec2f(220.0), 21.0);
  let mancha = nuvem(p, vec2f(5.0), 25.0);
  var c = vec3f(0.92 + 0.13 * acaso(qual, 1.0)) * (0.78 + 0.26 * grao + 0.22 * mancha);
  // chicletes velhos
  let celula = floor(p * 14.0);
  let centro = vec2f(acaso(celula, 31.0), acaso(celula, 32.0)) * 0.6 + 0.2;
  let chiclete = select(0.0, 1.0 - smoothstep(0.018, 0.024, length(fract(p * 14.0) - centro) * 0.214), acaso(celula, 33.0) < 0.06);
  c *= 1.0 - 0.22 * chiclete;
  return Ponto(topo * 0.006 + grao * 0.0009 + b.borda * 0.0, mix(0.5, 1.0, topo), 0.86 - 0.12 * mancha, mix(vec3f(0.36, 0.34, 0.31), c, topo));
}

fn tijolos(p: vec2f) -> Ponto {
  let torto = (vec2f(ruido(p, vec2f(64.0), 5.0), ruido(p, vec2f(64.0), 6.0)) - 0.5) * 0.0024;
  let b = blocos(p + torto, 2.1, vec2f(10.0, 28.0), 0.0045, 0.003, true);
  let topo = smoothstep(0.0015, -0.0035, b.borda);
  let grao = nuvem(p, vec2f(130.0), 41.0);
  let claro = 0.74 + 0.46 * acaso(b.qual, 1.0) - select(0.0, 0.26, acaso(b.qual, 4.0) < 0.07);
  let tinta = mix(vec3f(1.10, 0.95, 0.90), vec3f(0.93, 1.02, 1.05), acaso(b.qual, 2.0));
  return Ponto(topo * (0.0055 + (acaso(b.qual, 5.0) - 0.5) * 0.002) + grao * 0.0016, mix(0.62, 1.0, topo), 0.90 - 0.10 * topo,
    mix(vec3f(1.05, 1.25, 1.38) * (0.80 + 0.3 * grao), claro * tinta * (0.84 + 0.32 * grao), topo));
}

// Tinta grossa sobre ferro: ondas, pingos e lascas raras.
fn tinta(p: vec2f) -> Ponto {
  let onda = nuvem(p, vec2f(18.0), 51.0);
  let casca = nuvem(p, vec2f(140.0), 55.0);
  let lasca = smoothstep(0.775, 0.79, nuvem(p, vec2f(40.0), 59.0));
  let c = vec3f(0.95 + 0.10 * onda) * mix(1.0, 0.80, lasca);
  return Ponto(onda * 0.0040 + casca * 0.0007, 1.0, 0.42 + 0.22 * onda + 0.2 * lasca, mix(c, c * vec3f(1.08, 0.90, 0.76), lasca));
}

fn cobertura(p: vec2f) -> Ponto {
  let grao = nuvem(p, vec2f(200.0), 61.0);
  let mancha = nuvem(p, vec2f(4.0), 65.0);
  let emenda = smoothstep(0.004, 0.0, abs(fract(p.x * 4.0) - 0.5) * 1.0 - 0.002);
  return Ponto(grao * 0.004 + emenda * 0.004, 1.0, 0.92, vec3f(0.72 + 0.35 * grao + 0.45 * mancha) * (1.0 - 0.35 * emenda));
}

fn granito(p: vec2f) -> Ponto {
  let grao = ruido(p, vec2f(190.0), 71.0);
  let largo = nuvem(p, vec2f(22.0), 73.0);
  let picado = nuvem(p, vec2f(60.0), 77.0);
  return Ponto(picado * 0.0045, 1.0, 0.70 + 0.15 * picado, vec3f(0.66 + 0.44 * grao + 0.26 * largo));
}

fn fibras(p: vec2f) -> Ponto {
  let f = nuvem(p, vec2f(40.0, 6.0), 81.0);
  let sulco = smoothstep(0.62, 0.38, f);
  return Ponto(f * 0.0035, 1.0 - 0.35 * sulco, 0.90, vec3f(0.70 + 0.55 * f));
}

// Manchas largas: tres nuvens independentes, usadas em outra escala para quebrar a repeticao.
fn manchas(p: vec2f) -> Ponto {
  return Ponto(0.0, 1.0, 0.5, vec3f(nuvem(p, vec2f(6.0), 91.0), nuvem(p, vec2f(9.0), 95.0), nuvem(p, vec2f(24.0), 99.0)));
}

// Grama aparada: tufos finos, com falhas mais secas.
fn grama(p: vec2f) -> Ponto {
  let fio = ruido(p, vec2f(150.0, 60.0), 101.0) * 0.5 + ruido(p, vec2f(64.0, 170.0), 103.0) * 0.5;
  let tufo = nuvem(p, vec2f(14.0), 105.0);
  let seco = smoothstep(0.55, 0.75, nuvem(p, vec2f(5.0), 109.0));
  return Ponto(fio * 0.012 + tufo * 0.008, 0.55 + 0.45 * fio, 0.95, (0.45 + 0.85 * fio) * (0.75 + 0.5 * tufo) * mix(vec3f(1.0), vec3f(1.45, 1.10, 0.80), seco));
}

// Asfalto: pedrisco, remendos e rachaduras seladas com piche.
fn asfalto(p: vec2f) -> Ponto {
  let grao = ruido(p, vec2f(300.0), 111.0);
  let mancha = nuvem(p, vec2f(4.0), 113.0);
  let torto = vec2f(nuvem(p, vec2f(7.0), 117.0), nuvem(p, vec2f(7.0), 121.0));
  let veio = abs(nuvem(p + torto * 0.06, vec2f(3.0), 125.0) - 0.5);
  let racha = smoothstep(0.006, 0.002, veio) * smoothstep(0.50, 0.58, mancha);
  let claro = (0.70 + 0.55 * grao) * (0.78 + 0.44 * mancha);
  return Ponto(grao * 0.0022 - racha * 0.002, 1.0, mix(0.90, 0.55, racha), vec3f(claro) * mix(1.0, 0.35, racha));
}

fn ponto(camada: u32, p: vec2f) -> Ponto {
  switch camada {
    case 0u: { return pedras(p); }
    case 1u: { return lajes(p); }
    case 2u: { return tijolos(p); }
    case 3u: { return tinta(p); }
    case 4u: { return cobertura(p); }
    case 5u: { return granito(p); }
    case 6u: { return fibras(p); }
    case 7u: { return manchas(p); }
    case 8u: { return grama(p); }
    default: { return asfalto(p); }
  }
}

@compute @workgroup_size(8, 8)
fn pintar(@builtin(global_invocation_id) g: vec3u) {
  let p = (vec2f(g.xy) + 0.5) / LADO;
  let a = ponto(g.z, p);
  let passo = LADOS[g.z] / LADO;
  let dx = (ponto(g.z, p + vec2f(1.0 / LADO, 0.0)).alto - a.alto) / passo;
  let dy = (ponto(g.z, p + vec2f(0.0, 1.0 / LADO)).alto - a.alto) / passo;
  textureStore(relevo, g.xy, g.z, vec4f(clamp(vec2f(dx, dy), vec2f(-1.0), vec2f(1.0)) * 0.5 + 0.5, a.cavidade, a.rugosidade));
  textureStore(cor, g.xy, g.z, vec4f(a.cor * 0.5, 1.0));
}

// Cada nivel menor e a media de quatro pontos do anterior.
@group(0) @binding(0) var maior: texture_2d_array<f32>;
@group(0) @binding(1) var menor: texture_storage_2d_array<rgba8unorm, write>;

@compute @workgroup_size(8, 8)
fn reduzir(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= textureDimensions(menor))) { return; }
  let c = g.xy * 2u;
  textureStore(menor, g.xy, g.z, 0.25 * (textureLoad(maior, c, g.z, 0) + textureLoad(maior, c + vec2u(1u, 0u), g.z, 0)
    + textureLoad(maior, c + vec2u(0u, 1u), g.z, 0) + textureLoad(maior, c + 1u, g.z, 0)));
}
