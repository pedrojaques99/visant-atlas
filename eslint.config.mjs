// Portão contra o bug silencioso: nome não declarado (uma edição que apaga um `const` usado em outro lugar só
// aparecia no navegador, como erro que parava o desenho). Só regras de correção, nada de estilo.
import globals from "globals";

const correcao = { "no-undef": "error", "no-dupe-keys": "error", "no-unreachable": "error", "no-self-assign": "error", "no-dupe-else-if": "error", "no-import-assign": "error", "no-const-assign": "error", "no-func-assign": "error", "no-unsafe-finally": "error", "valid-typeof": "error" };
export default [
  { ignores: ["ui/vendor/**", "node_modules/**", "workspace/**", "**/*.min.js"] },
  { files: ["ui/**/*.{mjs,js}"], languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.browser } }, rules: correcao },
  { files: ["*.mjs", "scripts/**/*.mjs", "test/**/*.mjs"], languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.node } }, rules: correcao },
];
