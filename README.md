# Elias ems

A Home Assistant app repository for Elias EMS and PV Curtailment. See
[project documentation](docs/project.md) for the full energy management system
that remains in development.

## Installing in Home Assistant

Requires Home Assistant OS or Supervised on amd64 or aarch64.

1. Open **Settings → Apps → App store** and choose **Repositories** from the menu.
2. Add `https://github.com/elias-ems/elias-ems`.
3. Install **Elias ems** for the Hello World preview or **Elias-ems PV Curtailment**
   for price-based solar curtailment. The PV helper builds on your Home Assistant host.
4. Start the app and open its web UI. For PV setup or migration, follow the
   [PV helper instructions](app-helper-pv-curtail/README.md).

## Development

### Tooling

The tools that don't come from npm are pinned in [mise.toml](mise.toml) — and Node itself in [.node-version](.node-version), which mise and GitHub Actions both read — so [mise](https://mise.jdx.dev/) installs the lot at the right versions:

```bash
mise install
```

| Tool | Version | Needed for |
| --- | --- | --- |
| **Node** | 26.12.0 | Everything. The add-on requires Node >= 24, and note that the published images pin `node:24-alpine` rather than this version — that is also why it ships for `aarch64` and `amd64` only, since Node 24 has no 32-bit ARM builds. See [AGENTS.md](AGENTS.md#framework-and-toolchain) for the three places a Node major is pinned and why they are separate. |
| **GitHub CLI (`gh`)** | 2.102.0 | Opening pull requests and reading CI from the terminal. |

Everything else — Vite, Biome, Playwright, lefthook — is an npm devDependency and arrives with `npm install`. Playwright also needs its browser downloaded once: `npx playwright install chromium`.

### Getting started

```bash
cd addon && npm install && npm run dev:mock
```

`npm install` is also what installs the git hooks. See [AGENTS.md](AGENTS.md) for the full command list, the ingress quirks worth knowing before touching `server.js`, and why this repo uses Biome rather than ESLint.

### Home Assistant apps and releases

Add `https://github.com/elias-ems/elias-ems` to the Home Assistant app store.
It lists two independently installable apps.

| App | Folder | GitHub release tag |
| --- | --- | --- |
| Elias EMS preview | [app-elias-ems/](app-elias-ems/) | `v<version>` |
| Elias-ems PV Curtailment | [app-helper-pv-curtail/](app-helper-pv-curtail/) | `helper-pv-curtail-v<version>` |

The preview shows Hello world on Home, Diagnostics, and Settings. Existing
energy management source stays in `addon/` for development and tests. The
preview does not run its battery or PV controllers.

[Release instructions](docs/app-releases.md) cover versioning and per-app notes.
[PV helper migration](app-helper-pv-curtail/README.md#migrate-an-existing-pv-helper)
covers moving settings from the standalone repository.

### The documentation site

[site/](site) is the VitePress source for <https://elias-ems.github.io/elias-ems/>, deployed by [.github/workflows/docs.yml](.github/workflows/docs.yml) on every push to `main`. Its own npm project:

```bash
cd site && npm install && npm run docs:dev
```

The user guide is written by hand under `site/guide/`. The "Under the hood" section is *generated* at build time from `docs/` by `site/scripts/sync-docs.mjs`, which rewrites each doc's links — source files become GitHub URLs, sibling docs become pages — so `docs/` stays the single source of truth and `site/internals/` is gitignored output. `npm run docs:build` fails on a dead link, which is what catches a doc that moved.
