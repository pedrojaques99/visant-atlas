# Security

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability). Expect an answer within a few days.

## How Atlas protects your data

- **Code and data are separate.** Your workspace (`ATLAS_DIR`) and `.env` never go to git. `npm run check:secrets` and the gitleaks job in CI check every change.
- **Keys stay in the environment.** `atlas.config.json` holds only the name of each variable. Atlas never reads credentials that belong to other tools.
- **Nobody gets in without a link.** Requests from the same machine count as the owner. Any other request, including one through a reverse proxy, needs a personal link. Without one, the server answers 401. Each link is stored only as a SHA-256 hash, printed once, and revocable with `npm run invite -- <person> --revogar`.
- **Pruned on the server.** What a role cannot see (deals, prices, other brands, other people's tasks) is removed from the response before it leaves the server.
- **Files stay inside their folders.** Only `ui/` and the workspace's `midia/` are served, and a request that tries to climb out of them gets a 404. A brand's media is served only to people who can see that brand.

When you run Atlas on a server, put it behind HTTPS so the link cookie is marked `Secure`.
