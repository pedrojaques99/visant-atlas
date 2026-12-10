# Recipes

A recipe tells Atlas how one tool's output becomes tasks. Atlas calls the tool through its MCP server, takes the list from the answer, and maps each field.

```json
{
  "nome": "Linear",
  "url": "https://mcp.linear.app/mcp",
  "tokenEnv": "LINEAR_API_KEY",
  "ajuda": "Where to create the key",
  "testado": false,
  "tarefas": {
    "ferramenta": "list_issues",
    "args": { "assignee": "me" },
    "lista": "issues",
    "campos": { "id": "identifier", "titulo": "title", "estado": "status", "resp": "assignee", "prazo": "dueDate", "url": "url", "cliente": "project" }
  }
}
```

| Field | What it is |
|---|---|
| `url` | The MCP server over HTTP. For a local server, use `comando` + `args` (+ `env`, whose values are env var names) instead |
| `tokenEnv` | Name of the env var with the key. Sent as `Authorization: Bearer` |
| `tarefas.ferramenta` / `args` | The MCP tool to call and its arguments. A value written `<like this>` is asked for by `npm run connect` |
| `tarefas.lista` | Dotted path to the array in the tool's JSON answer. Leave it empty when the answer is the array itself |
| `tarefas.campos` | Atlas field → path in each item (`assignee.login`). An object with `name`, `nome`, `login` or `title` is reduced to that text |

Atlas task fields: `id`, `titulo` (title), `estado` (status), `resp` (owner), `prazo` (due date, `YYYY-MM-DD`), `url`, `cliente` (the brand slug in your workspace).

To find a tool's name and the shape of its answer, connect it as "Any other MCP server": `npm run connect` lists its tools. A connector in `atlas.config.json` can override any field of its recipe, such as `args` or `campos`. Set `testado` to `true` only after you have synced real data with the recipe.
