# Elias EMS

Two apps for Home Assistant OS or Supervised on amd64 and aarch64.

1. Open **Settings → Apps → App store** and choose **Repositories** from the menu.
2. Add `https://github.com/elias-ems/elias-ems`.
3. Install and start the app you want, then open its web UI.

| App | Purpose |
| --- | --- |
| [Elias EMS](apps/elias-ems/) | View energy prices, household usage, solar production, and diagnostics. |
| [PV Curtailment](apps/helper-pv-curtail/) | Limit solar production when export prices are low. Includes setup and migration instructions. |

See [development commands](AGENTS.md#development) and [release instructions](docs/app-releases.md).
