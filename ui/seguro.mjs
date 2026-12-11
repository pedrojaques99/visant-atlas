// Uma regra só, no navegador e no servidor, pro que vira atributo de HTML a partir de dado (mapa, board, importação).
// Imagem: https:, /midia/ ou data:image (raster). Link: https: ou http:. Cor: hex ou oklch(). Slug: [a-z0-9-].
// O que não passa vira "" (na tela) ou recusa a importação inteira (no servidor). Nunca javascript:, nunca url() em CSS.
const IMG = /^(https:\/\/[^\s"'<>`\\]+|\/midia\/[^\s"'<>`\\]+|data:image\/(png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]+)$/i;
const LINK = /^https?:\/\/[^\s"'<>`\\]+$/i;
const COR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|oklch\(\s*[0-9.]+%?\s+[0-9.]+%?\s+[0-9.]+(deg)?\s*(\/\s*[0-9.]+%?\s*)?\))$/i;
const SLUG = /^[a-z0-9-]+$/;

export const imgValida = (u) => typeof u === "string" && IMG.test(u.trim());
export const linkValido = (u) => typeof u === "string" && LINK.test(u.trim());
export const corValida = (c) => typeof c === "string" && COR.test(c.trim());
export const slugValido = (s) => typeof s === "string" && SLUG.test(s);

/** Campos de dado que viram src/href/style: o nome do campo diz a regra. */
export const CAMPOS = {
  img: imgValida, logo: imgValida, foto: imgValida, respFoto: imgValida,
  url: linkValido, link: linkValido, figma: linkValido,
  cor: corValida,
};
