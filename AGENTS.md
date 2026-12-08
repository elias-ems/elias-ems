# Elias EMS

The root `repository.yaml` describes the Home Assistant catalog. Each app owns
its manifest, Dockerfile, and tests under `apps/`. Keep the catalog URL, app
slugs, image names, and release tag conventions stable.

See [architecture](docs/architecture.md), [roadmap](docs/roadmap.md),
[app releases](docs/app-releases.md), and
[Home Assistant app standards](docs/coding-standards/home-assistant/app.md).

## Development

`mise install` installs the versions pinned in `.node-version` and `mise.toml`.
The app images run on Node 24. Keep the helper's `@types/node` on that major.

Run the Elias EMS route tests from the root:

```sh
npm --prefix apps/elias-ems ci
npm --prefix apps/elias-ems test
docker build -f apps/elias-ems/Dockerfile .
```

Edit shared UI in `libs/ui/`. The preview image uses the repository root as its
build context to include that source. Supervisor builds the helper from its app
directory, so it uses the checked-in copy under `apps/helper-pv-curtail/vendor/ui/`.
After editing the shared source, run this from the repository root and commit both:

```sh
rsync -a --delete libs/ui/ apps/helper-pv-curtail/vendor/ui/
```

CI checks that the two directories match.

Run the helper checks from `apps/helper-pv-curtail/`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
docker build .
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
[image workflow](.github/workflows/image.yml) checks EMS image changes and
publishes EMS releases to GHCR before updating the catalog version.
