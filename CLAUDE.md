# Working on Health

A personal health dashboard (Garmin, Withings): a web app and an MCP server. This file is public;
keep anything personal out of it.

- **Stack:** Effect only. The server is `effect/http`'s router (`src/server/`), the data
  `effect/sql` on SQLite, the public API one list of tools served as MCP and REST (`src/api/`),
  the pages Effect UI (`src/ui/`), rendered on the server and brought alive in the browser. Node
  runs the TypeScript sources as they are; Vite builds only the browser's bundle. Effect's own
  guides are in `node_modules/effect/AGENTS.md` and `node_modules/effect/ai-docs/`: read them
  before writing Effect UI.
- **Git:** work on a feature branch and open a pull request. A push to `main` publishes the
  `:latest` image that servers deploy.
- **Gate:** `pnpm check && pnpm test && pnpm build`, all green before a push. `pnpm check` is the
  format, the spelling, shellcheck, the lint, the types and knip; `pnpm check:security` reads the
  workflows, the secrets and the known vulnerabilities, after a change to a workflow or a
  dependency. The tools beside Node are mise's (`mise install`). Format only the files you touch
  with `pnpm exec oxfmt <files>`. Never run `pnpm fix`: its `--fix-dangerously` rewrites unrelated
  files.
- **Lint:** the rules are Effect's (`oxlint.config.ts`). `Arr`, `Str`, `Rec`, `Num` and `pipe`
  rather than the native methods, a `Schema` for every JSON, `DateTime` and the clock for the
  time, the `Path`, `FileSystem` and crypto services rather than `node:*`. Tests are
  `@effect/vitest`'s, their layer given once (`layer(...)`, or `over(...)` of `test/over.ts`). A
  rule is turned off on one line, with its reason: `// oxlint-disable-next-line <rule> -- <why>`.
  A word the spell-check refuses and that is right goes into `cspell.json`.
- **Data:** `data/` holds private health data and `.tokens/` session tokens. Tests and scripts
  never write into them (use temp copies), and nothing from them leaves for an outside service. Three
  exceptions, in the app itself: what the user sends to Claude with a button that says what leaves;
  once turned on in `/settings`, a place rounded to 0.05° to Open-Meteo (`src/weather/`); and the
  coach's messages (`src/proactive/`), to the ntfy server or through the browser's relay they chose
  there.
- **Claude in the app** (`src/assistant/`): Claude Code on the owner's own subscription, never an API
  key. It reads and proposes; the code computes and decides, and nothing it says is saved unseen.
- **Optional parts:** what is not the core dashboard is a feature of `src/features.ts`, off by
  default and turned on in `/settings`: its tools carry `feature`, its pages are in `FEATURE_OF`
  (`src/ui/routes.ts`), its sections on a core page read the settings.
- **Look:** the drawing is in `src/ui/styles/`, a file a family of parts, shared by the themes; a
  theme (`public/themes/<theme>.css`) is its tokens, plus the rare override that starts with
  `:root`. No colour or font outside the tokens, a radius a token (`50%` a disc, `999px` a pill),
  space from the scale 4 8 12 16 24 32 48 64 96 (2 6 10 20 40 inside a part; what lines a part up
  with another is listed in the test), and a class a page uses is styled there
  (`src/ui/themes.test.ts`). Refuge's light is the hour's over Paris, one for the whole app
  (`src/ui/light.ts`): no page chooses its own. A page says what its data
  mean in one sentence, then the figure that matters, its drawing, and the rest folded.
- **The running server:** never `pkill`/`killall` node by pattern; stop only processes you
  started, and use another port for test servers. Deployment and the single-writer rule:
  `deploy/README.md`.
- **Language:** code, comments and commits in English; UI text in French.

## This fork

This is the `jarvis` branch of a fork of vafanassieff/health: upstream's `main`, our open pull
requests and what is not proposed yet, running on our own server.

- **Context first:** if `data/handoff/HANDOFF.md` exists (private, never in git), read it and
  `data/handoff/memory/` before anything else.
- **Git**, instead of the rule above: commit on `jarvis` or a feature branch, push to the `fork`
  remote only; never push to `origin`. A pull request upstream goes from a `feat/*` branch of the
  fork, cut from `origin/main`, and only when the user asks for it; the same branch is merged into
  `jarvis`.
- **Names:** the app is Health everywhere a user reads it. The first names stay where the server
  knows them: the image (`ghcr.io/azurwastaken/garmin:jarvis`, built by a push to `jarvis` that
  passes CI), the folder `/opt/jarvis`, the compose project and its volumes.
- **Deployment:** on the server itself, `deploy/remote/deploy.sh /opt/jarvis`, once the user says
  so. Never `deploy/deploy.sh`: it sends the repository's Caddyfile, and the server's own serves
  other sites too.
