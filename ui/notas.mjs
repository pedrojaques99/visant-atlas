// Regras das notas que a tela e o servidor dividem (puro, sem DOM): a chave global de um item e as cores do grifo.
export const GRIFOS = ["amarelo", "verde", "azul", "rosa"];
/** Cor de cada grifo: canvas do grafo e CSS (--grifo-*) leem daqui, um lugar só. */
export const COR_GRIFO = { amarelo: "#f5d547", verde: "#5fd38d", azul: "#52ddeb", rosa: "#f07fb0" };

/** Id global do item: o mesmo na agência e no mapa da marca (`roane:d1`, `VSN-887`, `p:flavia`). */
export function chaveDo(no, slug) {
  if (!no?.id) return null;
  if (no.origem?.slug) return `${no.origem.slug}:${no.origem.id}`;
  if (!slug || slug === "agencia" || no.board || /^(p|l):/.test(no.id) || no.id.includes(":")) return no.id;
  return `${slug}:${no.id}`;
}
