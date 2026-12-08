# Architecture

- [Elias EMS](../apps/elias-ems/) uses React Router in framework mode. Express
  serves the production build and applies Home Assistant's ingress prefix to
  the route basename and asset manifest. Route loaders read energy and Doctor
  data from Home Assistant, and the Settings action writes to the app's own
  data directory.
- [PV curtailment](../apps/helper-pv-curtail/) is a React Router app with a
  server-side control loop. It reads price and inverter state through Home
  Assistant and writes the configured inverter limit.
- [The catalog manifest](../repository.yaml) is shared. Each app supplies its
  own manifest and Dockerfile. See [app releases](app-releases.md) for how
  the EMS image and source-built helper ship.
