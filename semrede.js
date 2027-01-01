// Pede ao navegador que guarde o jogo no aparelho, e conta na tela inicial quando ja da para jogar sem rede.
import { INICIO } from "./menu.js";

export async function guardarJogo(menu) {
  const nota = document.getElementById("guardado"), casa = navigator.serviceWorker;
  if (!casa) return;
  const contar = texto => { nota.textContent = texto; nota.hidden = false; };
  const pronto = () => contar("Guardado neste aparelho: abre mesmo sem rede.");
  const tinha = Boolean(casa.controller);
  if (tinha) pronto();
  try {
    const registro = await casa.register("guardar.js", { updateViaCache: "none" });
    navigator.storage?.persist?.().catch(() => {});

    // versao nova: troca so na tela inicial, para nunca interromper quem joga
    const trocar = novo => {
      if (menu.modo !== INICIO) return;
      casa.addEventListener("controllerchange", () => { if (menu.modo === INICIO) location.reload(); }, { once: true });
      novo.postMessage("assumir");
    };
    const seguir = novo => {
      if (!novo) return;
      contar(tinha ? "Baixando a versão nova…" : "Guardando o jogo neste aparelho… Não saia da rede ainda.");
      novo.addEventListener("statechange", () => {
        if (novo.state === "installed" && tinha) { pronto(); trocar(novo); }
        else if (novo.state === "activated" && !tinha) pronto();
        // a versao antiga continua inteira se a nova nao chegar
        else if (novo.state === "redundant" && tinha) pronto();
        else if (novo.state === "redundant") contar("Não deu para guardar o jogo neste aparelho. Recarregue a página para tentar de novo.");
      });
    };
    if (registro.waiting && tinha) trocar(registro.waiting);
    seguir(registro.installing);
    if (registro.active && !registro.installing) pronto();
    registro.addEventListener("updatefound", () => seguir(registro.installing));
    // o navegador so procuraria versao nova segundos depois; sem rede, isto falha e vale a guardada
    if (tinha) registro.update().catch(() => {});
  } catch (e) {
    // servido por outro programa, ou endereco que o navegador nao considera seguro: joga-se so com rede
    console.info(`Jogo não guardado: ${e.message}`);
  }
}
