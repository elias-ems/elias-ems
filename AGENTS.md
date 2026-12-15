# Elias EMS

The root `repository.yaml` describes the Home Assistant catalog. Each app owns
its manifest, Dockerfile, and tests under `apps/`. Keep the catalog URL stable. Use `ems` and
`pv-curtail-helper` for directories, slugs, image names and release tag prefixes.
Release workflows switch catalog identities after verifying published images.

See [architecture](docs/architecture.md), [roadmap](docs/roadmap.md),
[app releases](docs/app-releases.md), and
[Home Assistant app standards](docs/coding-standards/home-assistant/app.md).

## Development

Before finishing work, follow the [code review skill](.skills/code-review/SKILL.md).

`mise install` installs the versions pinned in `mise.toml`.

Run the Elias EMS route tests from the root:

```sh
npm --prefix apps/ems ci
npm --prefix apps/ems test
docker build -f apps/ems/Dockerfile .
```

Edit shared UI in `libs/ui/`. Both release images use the repository root as
their Docker build context.

Run the helper checks from `apps/pv-curtail-helper/`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
# From the repository root
docker build -f apps/pv-curtail-helper/Dockerfile .
```

Use `npm run start:ingress` in the helper directory for a manual test behind
the mock Home Assistant ingress proxy.

## Home Assistant ingress

Home Assistant proxies the app under a per-session prefix. Preserve the
helper's React Router basename and asset URL handling in
[server.js](apps/pv-curtail-helper/server.js). Test ingress changes through the
mock proxy. The EMS server also uses the ingress prefix to build links and
serve client assets. Keep both apps accessible from the Home Assistant panel.

## CI

[CI](.github/workflows/ci.yml) runs both apps' tests on every pull request. The
helper also builds on amd64 and aarch64. The
[Elias EMS image workflow](.github/workflows/ems-image.yml) checks preview
image changes. The preview and
[PV Curtailment image workflow](.github/workflows/pv-curtail-helper-image.yml)
publish their respective releases to GHCR before updating the catalog version.
