# Elias EMS

Two apps for Home Assistant OS or Supervised on amd64 and aarch64.

1. Open **Settings → Apps → App store** and choose **Repositories** from the menu.
2. Add `https://github.com/elias-ems/elias-ems`.
3. Install and start the app you want, then open its web UI.

| App | Purpose |
| --- | --- |
| [Elias EMS](apps/elias-ems/) | View energy prices, household usage, solar production, and diagnostics. |
| [PV Curtailment](apps/helper-pv-curtail/) | Limit solar production when export prices are low. Includes setup and migration instructions. |

## Home Assistant blueprints

[Import EVCC afternoon fallback](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2Felias-ems%2Felias-ems%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fevcc-afternoon-fallback.yaml)
and create one automation per EVCC load. Adding the app repository to the
Home Assistant app store does not import blueprints.

Choose the EVCC mode selector, activity sensor, and enable toggles. Set a
fallback start and a later deadline on the same day. For example, use
14:00–15:30 and a DHW temperature below 45°C as an extra start condition for
the Hybrox 5. For a kitchen boiler, use 13:45–14:00 and leave extra start
conditions empty.

Elias EMS Doctor shows whether Home Assistant has imported the blueprint.
That check is optional and does not verify whether an automation uses it.

See [development commands](AGENTS.md#development) and [release instructions](docs/app-releases.md).
