# Visant Atlas

[Português](README.pt-BR.md)

A map of the decisions behind every brand you design. Atlas keeps on record what the client approved, vetoed or left open, which file is the source of truth, and which task is waiting on which decision. It then shows all of it as one graph per brand, plus one map for the whole studio.

Taste is the history of decisions. Atlas keeps that history where a new designer, a freelancer or an AI can read it before they start.

## Quick start

```bash
git clone https://github.com/pedrojaques99/visant-atlas
cd visant-atlas
npm install
npm run init -- "Your studio"
npm run dev
```

Open http://localhost:5208. You get two example brands. They are fictional, so you can safely click around, then replace them with your own.

Requires Node 20 or later. The Python scripts (thumbnails, logos, avatars) are optional and need Pillow.

## Your data stays yours

The code is public, and your data is not part of it.

| Where | What | In git? |
|---|---|---|
| `workspace/` (or `ATLAS_DIR`) | `atlas.config.json`, `dados/` (maps, tasks, lessons, access), `midia/` | No |
| `.env` | API keys and tokens | No |
| everything else | the engine, the example, recipes, tests | Yes |

Keep your workspace in a private repository of its own if you want history and backup.

Before every push, run `npm run check:secrets`. It reads the names of your brands, clients and people from your workspace and fails if any of them appears in a file git would publish. It also runs [gitleaks](https://github.com/gitleaks/gitleaks) when it is installed. CI runs gitleaks on every pull request.

## Connect your tools

Every tool connects through [MCP](https://modelcontextprotocol.io). Any service that has an MCP server can feed Atlas, over HTTP or as a local command. When a tool has no MCP server, export a CSV.

```bash
npm run connect     # pick a recipe, name the env var with your key, see a 5-task preview, save
npm run sync        # pull tasks from every connector
```

A connector lives in `workspace/atlas.config.json`. It stores only the name of the environment variable, never the key itself:

```json
{ "id": "linear", "receita": "linear", "tokenEnv": "LINEAR_API_KEY" }
```

Recipes in `receitas/` describe how one tool's output becomes Atlas tasks: which tool to call, with which arguments, and which field is the title, the owner, the due date and so on. To add a tool, copy a recipe and change it. See [receitas/README.md](receitas/README.md).

| Recipe | Status |
|---|---|
| CSV file | tested |
| Visant Board | tested |
| Linear | not tested yet |
| GitHub Issues | not tested yet |

## AI capture (optional)

Paste a WhatsApp thread, a call transcript or an email. The AI proposes the decisions it finds, and nothing enters the map until someone confirms it. Pick the provider in `atlas.config.json`:

```json
"ia": { "provedor": "anthropic" }                                   // Claude (ANTHROPIC_API_KEY or `ant auth login`)
"ia": { "provedor": "gemini", "tokenEnv": "GEMINI_API_KEY" }
"ia": { "provedor": "openai", "baseUrl": "http://localhost:11434/v1" } // any OpenAI-compatible endpoint, e.g. Ollama
```

With no provider, capture still works by hand.

## Access

On your own machine you are the admin. When Atlas runs on a server, every person gets a personal link with a token (`npm run invite -- <person>`). Roles decide what each person sees: only admin and sales roles see deals and prices, and freelancers see only the brands they have tasks in. Data a role cannot see is removed on the server, not just hidden in the page.

Roles live in `workspace/dados/_acessos.json`. A button the role cannot use is not shown. To check what a role sees, the admin opens **View as → Preview access** on the studio map. A banner stays on screen until you exit the preview, and while it is on, the server answers exactly as it would for that role.

Each category on the map has an icon. People whose role can change icons open **Legend → Change icons** and pick from the 1,500 Phosphor icons. The choice applies to the whole studio.

## Agents (MCP)

Atlas is also an MCP server, so an agent can read a brand before it works on it and record what was decided. It talks to the running Atlas over its own API, so roles and permissions are the same as in the page. Register it in Claude Code:

```
claude mcp add atlas -- node /path/to/visant-atlas/scripts/atlas-mcp.mjs
```

| Tool | What it does |
|---|---|
| `atlas_marcas` / `atlas_marca` | the brands, and one brand's vetoes, taste, sources of truth, open questions, references, pieces and tasks |
| `atlas_buscar` / `atlas_em_aberto` | search every visible brand; questions still waiting for an answer |
| `atlas_referencias_brief` | a reference-search brief from the brand's taste and vetoes (reads only) |
| `atlas_registrar_decisao` / `atlas_responder` | record a decision or answer an open one (marked as written by an agent) |
| `atlas_mover_tarefa` | change a task's status on the board |

`ATLAS_URL` points it at another Atlas (default `http://127.0.0.1:5208`, where you are the admin). On a server, `ATLAS_TOKEN` takes a person's invite token and the agent sees only what that person sees.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | starts Atlas on port 5208 (`PORT` changes it) |
| `npm run init` | creates the workspace from the example |
| `npm run connect` / `sync` | adds a tool and pulls its tasks |
| `npm run invite -- <person>` | prints a personal link once; `--revogar` revokes it |
| `npm run mcp` | starts the MCP server over stdio (agents usually start it themselves) |
| `npm test` | runs the tests |
| `npm run check:secrets` | checks for private names and secrets before a push |

## License

[Apache 2.0](LICENSE).
