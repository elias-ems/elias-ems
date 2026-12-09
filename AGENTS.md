# Elias EMS

The root `repository.yaml` describes the Home Assistant catalog. Each app owns
its manifest, Dockerfile, and tests under `apps/`. Keep the catalog URL, app
slugs, image names, and release tag conventions stable.

See [architecture](docs/architecture.md), [roadmap](docs/roadmap.md),
[app releases](docs/app-releases.md),
[build standards](docs/coding-standards/build.md), and
[Home Assistant app standards](docs/coding-standards/home-assistant/app.md).

## Development

`mise install` installs the versions pinned in `mise.toml`.
Follow the [Node version alignment rule](docs/coding-standards/build.md#build-node-001--keep-node-versions-aligned) when changing Node.

Run the Elias EMS route tests from the root:

```sh
npm --prefix apps/elias-ems ci
npm --prefix apps/elias-ems test
docker build -f apps/elias-ems/Dockerfile .
```

Edit shared UI in `libs/ui/`. Both release images use the repository root as
their Docker build context.

Run the helper checks from `apps/helper-pv-curtail/`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
# From the repository root
docker build -f apps/helper-pv-curtail/Dockerfile.image .
```

Use `npm run start:ingress` in the helper directory for a manual test behind
the mock Home Assistant ingress proxy.

## Home Assistant ingress

Home Assistant proxies the app under a per-session prefix. Preserve the
helper's React Router basename and asset URL handling in
[server.js](apps/helper-pv-curtail/server.js). Test ingress changes through the
mock proxy. The EMS server also uses the ingress prefix to build links and
serve client assets. Keep both apps accessible from the Home Assistant panel.

## CI

[CI](.github/workflows/ci.yml) runs both apps' tests on every pull request. The
helper also builds on amd64 and aarch64. The
[Elias EMS image workflow](.github/workflows/elias-ems-image.yml) checks preview
image changes. The preview and
[PV Curtailment image workflow](.github/workflows/elias-ems-helper-pv-curtail-image.yml)
publish their respective releases to GHCR before updating the catalog version.
