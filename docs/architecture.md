# Architecture

- [Superstroom](../apps/superstroom/) uses React Router in framework mode. Express
  serves the production build and applies Home Assistant's ingress prefix to
  the route basename and asset manifest. Route loaders read energy and Doctor
  data from Home Assistant, and the Settings action writes to the app's own
  data directory.
- [Superstroom PV Curtailment](../apps/pv-curtailment/) is a React Router app with a
  server-side control loop. It reads price and inverter state through Home
  Assistant and writes the configured inverter limit.
- [The catalog manifest](../repository.yaml) is shared. Each app supplies its
  own manifest and Dockerfile. See [app releases](app-releases.md) for how
  both images ship.

## Shared libraries

Both apps import source from `libs/` and keep their own dependencies and
startup code. Libraries have no imports from either app.

- [app-runtime](../libs/app-runtime/) handles Vite configuration, streaming
  rendering and ingress. Node loads `ingress.mjs` directly from each release
  image. Vite bundles the renderer into each app.
- [home-assistant](../libs/home-assistant/) supplies authenticated request
  options, history parsing and sensor ID validation.
- [energy-prices](../libs/energy-prices/) handles EPEX discovery, EVCC
  tariff requests, price intervals and forecast windows. Superstroom PV Curtailment owns
  polling, cache expiry and control decisions.
- [ui](../libs/ui/) contains the app shell, cards, theme, fonts and chart
  controls. Each panel keeps its own price preference.
- [testing](../libs/testing/) provides the mock ingress proxy and listener.
  Neither release image includes these test utilities.

When adding a runtime library, check both Dockerfiles and their ignore files,
the Vite filesystem allowlist and the Superstroom image workflow's path filters.
Run both apps' tests from the [development guide](../AGENTS.md).
