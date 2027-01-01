// Medicao no aparelho: o mesmo lugar, pintado de varios jeitos, para saber onde o tempo vai. Aberta por ?medir.
export const PROVAS = [
  { nome: "leve", leve: {} },
  { nome: "leve, sem suavizar bordas", leve: { amostras: 1 } },
  { nome: "leve, com passe prévio", leve: { comPrevia: true } },
  { nome: "leve, cor lisa", leve: { chapado: true } },
  { nome: "leve, metade dos pontos", leve: {}, escala: 0.71 },
  { nome: "completo", leve: null },
];
// a primeira prova pega o aparelho ainda abrindo o jogo: espera mais
const AQUECE = 1500, ABRINDO = 6000, MEDE = 4000;

/** Roda as provas em sequencia. `trocar` monta a pintura de uma prova; `terminar` recebe o texto com os resultados. */
export function abrirMedicao(trocar, terminar) {
  const linhas = [];
  let qual = -1, desde = 0, n = 0, soma = 0, cpu = 0, montando = false;
  async function proxima() {
    montando = true;
    qual += 1;
    if (qual === PROVAS.length) return terminar(linhas.join("\n"));
    await trocar(PROVAS[qual]);
    [desde, n, soma, cpu, montando] = [performance.now(), 0, 0, 0, false];
  }
  proxima();
  return {
    get escala() { return PROVAS[qual]?.escala ?? 1; },
    anotar(ms, daLogica, triangulos, medida) {
      const passou = performance.now() - desde;
      const aquece = qual ? AQUECE : ABRINDO;
      if (montando || passou < aquece) return;
      n += 1;
      soma += ms;
      cpu += daLogica;
      if (passou < aquece + MEDE) return;
      linhas.push(`${PROVAS[qual].nome}: ${(1000 * n / soma).toFixed(1)} fps, ${(soma / n).toFixed(1)} ms (Blood ${(cpu / n).toFixed(1)}), ${(triangulos / 1000).toFixed(0)} mil triângulos, ${medida}`);
      proxima();
    },
  };
}
