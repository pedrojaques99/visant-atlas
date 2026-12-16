# Visant Atlas

[Português](README.pt-BR.md)

A map of the decisions behind every brand you design. Atlas keeps on record what the client approved, vetoed or left open, which file is the source of truth, and which task is waiting on which decision. It then shows all of it as one graph per brand, plus one map for the whole studio.

Taste is the history of decisions. Atlas keeps that history where a new designer, a freelancer or an AI can read it before they start.

## Quick start

```bash
git clone https://github.com/pedrojaques99/visant-atlas
cd visant-atlas
npm install
npm start
```

`npm start` creates what is missing (your `workspace/` from the example, and a `.env` from `.env.example`), starts Atlas and opens http://localhost:5208 in your browser. You get two example brands. They are fictional, so you can safely click around, then replace them with your own. To name your studio, edit `org.nome` in `workspace/atlas.config.json`, or run `npm run setup -- "Your studio"` before the first start.

Requires Node 22 or later, on macOS, Linux or Windows. Nothing else is needed: AI, connectors and the Python scripts (thumbnails, logos, avatars, which need Pillow) are all optional.

Something off? Run `npm run doctor`. It checks Node, the dependencies, the workspace, the keys your connectors expect and the port, and says what to do for each item that is missing.

### Troubleshooting

| Symptom | Fix |
|---|---|
| `Port 5208 is already in use` | Atlas may already be running: open the address. Otherwise pick another port: `PORT=5209 npm start` (PowerShell: `$env:PORT=5209; npm start`) |
| `Dependencies are missing` | `npm install` |
| The map is empty | the workspace has no brand maps: delete `workspace/` and run `npm start` again to get the example back |
| A connector syncs nothing | `npm run doctor` lists the env var it expects; add it to `.env` |
| `git clone` asks for a password | the repository is private for now: ask the owner to add you on GitHub |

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

## Art direction

The **Direction** view gathers the brand's taste into a tree: the concept at the trunk and one branch per axis (color, type, logo, imagery, graphics, material, voice). Each branch shows what holds, the rules, what is still open, the references, what was replaced and the pieces those decisions shaped. Empty axes show up too, so it is clear where direction is missing.

The axis comes from the map itself: the brand element a decision links to, the decision a reference inspires, or the title. A node can also store `eixo` explicitly.

**Suggest direction** proposes new branches from what was already approved. Every suggestion cites one to three decisions or references it comes from; one that cites none is dropped. Accepting turns it into a decision linked to that base. Discarding is remembered, so the same suggestion does not come back. With AI configured (see above) the button calls the provider. Without it, ask your agent over MCP: it reads the tree with `atlas_direcao` and suggests with `atlas_sugerir`.

## Access

On your own machine you are the admin. When Atlas runs on a server, every person gets a personal link with a token (`npm run invite -- <person>`). Roles decide what each person sees: only admin and sales roles see deals and prices, and freelancers see only the brands they have tasks in. Data a role cannot see is removed on the server, not just hidden in the page.

Roles live in `workspace/dados/_acessos.json`. A button the role cannot use is not shown. To check what a role sees, the admin opens **View as → Preview access** on the studio map. A banner stays on screen until you exit the preview, and while it is on, the server answers exactly as it would for that role.

Each category on the map has an icon. People whose role can change icons open **Legend → Change icons** and pick from the 1,500 Phosphor icons. The choice applies to the whole studio.

## Agents (MCP)

Atlas is also an MCP server, so an agent can read a brand before it works on it and record what was decided. It talks to the running Atlas over its own API, so roles and permissions are the same as in the page, and Atlas must be running (`npm start`).

The repository ships a `.mcp.json`, so Claude Code offers the `atlas` server the first time you open this folder: approve it and you are done. To use it from any other folder, register it once:

```
claude mcp add atlas -- node /path/to/visant-atlas/scripts/atlas-mcp.mjs
```

| Tool | What it does |
|---|---|
| `atlas_marcas` / `atlas_marca` | the brands, and one brand's vetoes, taste, sources of truth, open questions, references, pieces and tasks |
| `atlas_buscar` / `atlas_em_aberto` | search every visible brand; questions still waiting for an answer |
| `atlas_referencias_brief` | a reference-search brief from the brand's taste and vetoes (reads only) |
| `atlas_registrar_decisao` / `atlas_responder` | record a decision or answer an open one (marked as written by an agent) |
| `atlas_direcao` / `atlas_sugerir` | the art-direction tree by axis, including axes with no direction yet; proposes new branches with a base, which a person accepts or discards in the Direction view |
| `atlas_trazer` | brings a link (page or direct image) in as a reference: reads title, image and palette, and returns where it seems to belong, with the reason; links only the ids the person accepted |
| `atlas_mover_tarefa` | change a task's status on the board |

`ATLAS_URL` points it at another Atlas (default `http://127.0.0.1:5208`, where you are the admin). On a server, `ATLAS_TOKEN` takes a person's invite token and the agent sees only what that person sees.

**Against the cloud.** Sign the MCP in once with your Visant account (device flow: it prints one link, you approve it):

```
ATLAS_URL=https://atlas.visantlabs.com npm run mcp:entrar
claude mcp add atlas -e ATLAS_URL=https://atlas.visantlabs.com -- node /path/to/visant-atlas/scripts/atlas-mcp.mjs
```

The device flow and every refresh ask for `resource=<ATLAS_URL origin>`, so the token carries the Atlas audience: it works only on that Atlas, never on the Visant API or MCP. The tokens are stored encrypted in your user config folder (`%LOCALAPPDATA%\visant-atlas` on Windows, `~/.config/visant-atlas` elsewhere), never in the repo or `.env`, and only go to the Atlas you signed in to. The MCP refreshes them on its own; `npm run mcp:entrar -- --sair` forgets them. It opens your own workspace; to work in a workspace you were invited to (and accepted), set `ATLAS_WORKSPACE=<workspace id>`.

## Run in the cloud

The same Atlas can run hosted, with one workspace per Visant account and "Sign in with Visant" as the front door (`ATLAS_MODO=nuvem`). Nothing changes in local mode.

- Every route except the page, the UI files, `/api/saude` and `/api/auth/*` needs a Visant session. The first sign-in creates the account's workspace from `exemplo/`; that account is its admin.
- Invite links keep working inside a workspace: the owner creates them with the invite button next to **View as**, and they look like `/?w=<workspace>&t=<token>`.
- AI capture always goes through the Visant API and spends the account's credits; no provider keys live on the server. Connectors are off in the cloud.
- `GET /api/workspace/zip` downloads the whole workspace, to run it locally whenever you want. `POST /api/workspace/importar` (owner only; the download and import buttons sit in the account dock) replaces the workspace with a zip in the same format: every entry is checked first (paths, allowed folders and file types, uncompressed size against `ATLAS_COTA_MB`), then the swap happens at once and the previous workspace is kept as one backup (`<workspace>.anterior`), which counts in the quota. Fields that become links, images or colors (`img`, `logo`, `url`, `cores`…) must be https/`/midia/` URLs or hex/oklch colors, or the whole import is refused; the page itself runs under a CSP with no inline script. Invites and sessions stay; they never travel in the zip. To move a local workspace to the cloud: `npm run exportar`, then import the file.
- Agents can call the API with `Authorization: Bearer <Visant access token>` with the Atlas audience (`npm run mcp:entrar`) instead of the cookie: Atlas checks it with `POST /oauth/introspect`, authenticated as `visant-atlas` with `VISANT_ATLAS_CLIENT_SECRET`, and accepts only active tokens whose `aud` is its public origin (a Visant API or Board token is refused). Results are cached by hash for 10 s, rejections for 60 s, never past the token's expiry. It opens the same workspace the sign-in would. For AI capture, a Bearer request swaps its token at `/oauth/token` (RFC 8693 token exchange, scope `generate`) for a 10-minute Visant API token kept only in memory; browser sessions use their own sign-in token. `X-Atlas-Workspace` picks a workspace only where that account accepted an invite. Bearer requests skip the Origin check (no cookie) but keep the per-account rate limit.

| Variable | |
|---|---|
| `ATLAS_MODO` | `nuvem` (default `local`) |
| `NUVEM_DIR` | where workspaces and sessions live (Docker: `/data`, a volume) |
| `ATLAS_URL_PUBLICA` | public address; sign-in returns to `<it>/api/auth/callback/visant` (required) |
| `ATLAS_SEGREDO` | key that encrypts account tokens at rest (required, at least 32 random characters) |
| `VISANT_API` | default `https://api.visantlabs.com` |
| `VISANT_ATLAS_CLIENT_SECRET` | secret of the `visant-atlas` client (same value as in Visant Labs). Sent only as client auth to `/oauth/introspect` and `/oauth/token`, never logged. Empty: Bearer (MCP) answers 503 and sign-in keeps working |
| `ATLAS_PROXY_CONFIAVEL` | trusted proxy hops in front (cloud default 1, for Coolify/Traefik; 0 = socket address); the client IP is read from X-Forwarded-For counting from the right |
| `ATLAS_COTA_MB` · `ATLAS_MAX_UPLOAD_MB` · `ATLAS_TAXA_MIN` | workspace size (50), request size (2), API requests per account per minute (300) |

```sh
docker build -t visant-atlas .
docker run -p 5208:5208 -v atlas-data:/data -e ATLAS_URL_PUBLICA=https://atlas.example.com -e ATLAS_SEGREDO=... visant-atlas
```

## Cloud ↔ local

Working in both? The local Atlas can tell you what changed in the cloud and bring it in with one click. Set `ATLAS_URL=https://atlas.visantlabs.com` in `.env` and run `npm run mcp:entrar` once (the same login the MCP uses). A quiet chip then appears at the top right: "↓ 3 updates from the cloud".

- **Link first.** The first time, the chip reads "Link to the cloud": the cloud as it is today becomes the starting point (`workspace/.nuvem-base.json`, a snapshot of file hashes). Nothing is guessed about which side is newer; differences that exist at that moment are not counted as updates.
- **Three kinds of change.** *Update*: changed in the cloud, untouched here. *Local edit*: changed only here (stays, not counted). *Conflict*: changed on both sides with different content; it is listed and never overwritten.
- **The click** downloads the cloud zip, checks it with the same rules as an import (zip bomb, path traversal, reserved names, quota), replaces only the updates, and keeps the previous version of each replaced file in `<workspace>.nuvem-anterior/<date>/`. Open screens reload.
- **Safety.** The cloud URL comes only from `ATLAS_URL`, never from a request. The Bearer goes only to that origin (https, or localhost), and a redirect is refused. The local server only asks the cloud while a screen is open and visible (about every 30 s, with `If-None-Match`; it backs off on errors).
- `GET /api/nuvem/estado` (local only; 404 in the cloud) returns `{ configurada, atualizacoes, conflitos, locais, ultimaChecagem }`; the cloud side adds `GET /api/workspace/versao` (`{ arquivos: { path: sha256 } }`, owner only).

Local → cloud is not automatic yet: export with `npm run exportar` and import the zip.

## Scripts

| Command | What it does |
|---|---|
| `npm start` | sets up what is missing, starts Atlas and opens the browser (`--no-open` skips the browser) |
| `npm run setup -- "Studio"` | only the setup: workspace from the example and `.env`; never overwrites |
| `npm run doctor` | checks everything Atlas needs and says how to fix what is missing |
| `npm run dev` | starts the server only, on port 5208 (`PORT` changes it) |
| `npm run connect` / `sync` | adds a tool and pulls its tasks |
| `npm run invite -- <person>` | prints a personal link once; `--cargo <role>` for a new person, `--revogar` revokes it. The owner can also do it from the invite button next to **View as** |
| `npm run mcp` | starts the MCP server over stdio (agents usually start it themselves) |
| `npm run mcp:entrar` | signs the MCP in with your Visant account to talk to a cloud Atlas (`ATLAS_URL`) |
| `npm run exportar -- [file.zip]` | zips the local workspace in the format the cloud imports (no sessions, invites or temp files) |
| `npm run vendor:libs` | copies force-graph, d3-force and sortablejs (pinned devDependencies) into `ui/vendor/`; the page loads no script from a CDN |
| `npm test` | runs the tests |
| `npm run check:secrets` | checks for private names and secrets before a push |

## License

[Apache 2.0](LICENSE).
