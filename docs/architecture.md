# Architecture

- [Elias EMS](../apps/elias-ems/) uses a dependency-free Node HTTP server to render
  its Home, Diagnostics, and Settings screens. It reads energy data from Home
  Assistant and stores app settings in its own data directory.
- [PV curtailment](../apps/helper-pv-curtail/) is a React Router app with a
  server-side control loop. It reads price and inverter state through Home
  Assistant and writes the configured inverter limit.
- [The catalog manifest](../repository.yaml) is shared. Each app supplies its
  own manifest and Dockerfile. See [app releases](app-releases.md) for how
  the EMS image and source-built helper ship.
