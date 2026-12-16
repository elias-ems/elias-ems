# Superstroom

Two apps for Home Assistant OS or Supervised on amd64 and aarch64.

1. Open **Settings → Apps → App store** and choose **Repositories** from the menu.
2. Add `https://github.com/superstroom/homeassistant-apps`.
3. Install and start the app you want, then open its web UI.

| App | Purpose |
| --- | --- |
| [Superstroom](apps/superstroom/) | View energy prices, household usage, solar production, and diagnostics. |
| [Superstroom PV Curtailment](apps/pv-curtailment/) | Limit solar production when export prices are low. Includes setup and migration instructions. |

## Home Assistant blueprints

Adding the repository to the Home Assistant app store does not import blueprints.
Superstroom Doctor checks each import separately. Both checks are optional and
do not verify whether an automation uses the blueprint.

### EVCC charging stalled

[Import EVCC charging stalled](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2Fsuperstroom%2Fhomeassistant-apps%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fevcc-charging-stalled.yaml)
and create one automation per charge point. Select its connected, enabled
and charging binary sensors and a phone running the Home Assistant Companion
App. Optionally select the vehicle battery percentage sensor.

The phone gets an alert after five continuous minutes with the vehicle
connected, charging enabled and charging inactive. Adjust the duration if
needed. The automation requests notification removal when charging starts,
the vehicle disconnects, EVCC disables charging or 12 hours pass.

Leave wake-up actions empty for alerts only. To try waking a Volvo EX40,
for example, require its tracker to be home and its lock to be locked before
running your wake-up action. If you choose **Unlock**, the car may remain
unlocked. The blueprint never relocks it. Wake-up conditions only gate the
actions, which run once per stall.

### EVCC afternoon fallback

[Import EVCC afternoon fallback](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2Fsuperstroom%2Fhomeassistant-apps%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fevcc-afternoon-fallback.yaml)
and create one automation per EVCC load.

Choose the EVCC mode selector, activity sensor, and enable toggles. Set a
fallback start and a later deadline on the same day. For example, use
14:00–15:30 and a DHW temperature below 45°C as an extra start condition for
the Hybrox 5. For a kitchen boiler, use 13:45–14:00 and leave extra start
conditions empty.

See [development commands](AGENTS.md#development) and [release instructions](docs/app-releases.md).
