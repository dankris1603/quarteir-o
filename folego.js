// Resolucao que se ajusta sozinha no visual leve: desce quando a placa nao acompanha e sobe quando sobra.
const LENTO = 35, FOLGADO = 24, ALVO = 31, MENOR = 0.55, JANELA = 40, DESCARTA = 6;

export function abrirFolego() {
  let escala = 1, teto = 1, piso = MENOR, n = 0, soma = 0, antes = null;
  return {
    get escala() { return escala; },
    /** Um quadro de `ms`. Os primeiros depois de cada troca nao contam. */
    anotar(ms) {
      // uma travada isolada nao fala da placa
      if (++n <= DESCARTA) return;
      soma += Math.min(ms, 250);
      if (n < DESCARTA + JANELA) return;
      const media = soma / JANELA;
      n = soma = 0;
      if (antes) {
        const { de, ms: era } = antes;
        antes = null;
        // descer nao adiantou: o peso esta em outro lugar, e a nitidez volta
        if (escala < de && media > era * 0.96) { piso = escala = de; return; }
        if (escala > de && media > LENTO) { teto = escala = de; return; }
      }
      const nova = media > LENTO ? Math.max(piso, escala * Math.max(0.75, Math.sqrt(ALVO / media))) : media < FOLGADO ? Math.min(teto, escala * 1.1) : escala;
      if (Math.abs(nova - escala) < 0.02) return;
      antes = { de: escala, ms: media };
      escala = nova;
    },
  };
}
