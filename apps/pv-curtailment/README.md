# Superstroom PV Curtailment

A standalone Home Assistant app for price-based solar curtailment.

Superstroom PV Curtailment uses the grid meter, PV power readings, and your export tariff to decide how much your arrays should generate. It keeps the curtailment strategies, modulating and stepped inverter modes, optional battery and EV inputs, and decision logs from [Superstroom](https://github.com/superstroom/homeassistant-apps).

## Install

Using Claude or Codex with HA-MCP? Follow the [agent onboarding runbook](docs/ha-mcp-pv-onboarding.md).

1. In Home Assistant, add `https://github.com/superstroom/homeassistant-apps` to the app store repositories.
2. Install **Superstroom PV Curtailment**, start it, and open its web UI. Home Assistant pulls the prebuilt image on amd64 or aarch64.
3. In **Settings**, choose a signed grid power sensor in watts (positive for import), then add each PV array's current power sensor. For arrays you want to limit, enable curtailment on the array and enter its inverter's rated AC output in watts.
4. In **Settings → Prices**, enter your EVCC URL to use its feed-in tariff. A threshold of zero curtails when exporting costs money.
5. Follow **Finish setup** on Home, and open **Health → Doctor** to review live readings and setup checks. If a grid or PV power sensor is missing or unavailable, use **Find a power sensor**, check its reading, and apply it while curtailment is disabled. Review the export price and inverter settings, then adapt the automation YAML for each array. Enable PV curtailment once the grid, price source, and inverter settings are configured. Use **Health** to check decisions and event delivery.

If you migrate an array from Superstroom, disable its old curtailment first, then update the automation's event trigger to the new name shown in Settings. Renaming an array can change that name. If you already use the standalone app, update any inverter automation listening for the previous `helper_pv_curtail_` prefix as part of the upgrade.

## Migrate an existing installation

1. On the existing app, open **Settings → Back up or restore settings** and
   download its JSON backup. Keep the old app and its data for rollback.
2. Install Superstroom PV Curtailment from `https://github.com/superstroom/homeassistant-apps`. The app
   from this repository has a different Home Assistant identity and starts with
   fresh settings.
3. Start the new app and preview the JSON backup in **Settings → Back up or
   restore settings**. Compare the entities, tariffs, inverter settings, and
   curtailment state.
4. Stop the old app and verify its inverter limits are released before
   applying the backup in the new app. Disable **Start on boot** on the old
   app so a reboot cannot start both. Review the current EVCC feed-in rate
   after applying the backup, then enable curtailment.
5. Check the new app's Home and Health pages. Export its settings again
   to verify they match. Existing automations can keep their event names when
   the array settings and generated event names match the old app.

To roll back, stop the new app and disable its **Start on boot** option,
then restore the old app's boot option and start it. A Supervisor backup
belongs to the old app identity and is useful for recovering that installation.

## Price sources

Market prices come from Home Assistant's EPEX Predictor integration. Use **Health → Doctor** to select a discovered sensor, or enter its entity ID in **Settings → Prices**. An empty field uses automatic discovery. Home charts the sensor's market estimates, published values, and available Recorder history in Home Assistant's time zone.

Save the **EVCC URL** reachable from the app to show Import and Export tariffs. Curtailment uses the current EVCC feed-in rate in EUR/kWh. Doctor shows the rate used for decisions. The app releases PV limits when the current rate is missing, estimated, stale, or ambiguous. A missing market sensor still allows curtailment with a usable feed-in tariff.

### Check the EVCC tariff after upgrading

On startup, the app pauses active curtailment and releases the arrays if its EVCC URL has yet to be confirmed in this version. It reads your existing HA sensor and EVCC URL. Set up your contract's feed-in tariff in EVCC, review the current rate in Doctor, then enable curtailment. A restored backup also needs this check before it can control the arrays.

## Home dashboard

Home shows the readings from linked grid, PV, battery, and EV sensors. The PV Curtailment card lists the last 20 events accepted by Home Assistant since the app started, including releases.

## Inverter automation

The app emits a Home Assistant event for each array. Your automation translates it into the command supported by your inverter. This example uses an inverter entity that takes a percentage and accepts 100% to release the limit.

```yaml
alias: South roof PV limit
triggers:
  - trigger: event
    event_type: elias_ems_pv_curtail_south_roof_pv_limit
actions:
  - action: number.set_value
    target:
      entity_id: number.inverter_generation_limit
    data:
      value: "{{ trigger.event.data.limit_percent }}"
```

The event also carries `slug`, `array_id`, `title`, `limit_w`, `rated_power_w`, and `released`. Use `released` if your inverter has a separate action to clear its limit. The app attempts to release arrays on disable and graceful shutdown. An abrupt power loss can leave the last limit in force.

Battery and EV inputs are optional. Battery sensors use signed watts, positive while charging and negative while discharging. If PV and the battery share an inverter, verify how its PV limit affects charging.

## Back up settings

Open **Settings → Back up or restore settings** and download a JSON file before
experimenting. It contains PV arrays, grid and battery sensors, prices and
curtailment settings. Home Assistant credentials, automations and runtime
history stay in their original locations.

To restore, choose a file, select **Preview backup**, then review the changes
before selecting **Apply backup**. Applying releases any active PV limits. Check the current EVCC feed-in rate in Doctor before enabling the restored controller. Check that the entity IDs and
inverter automations match the Home Assistant installation receiving the backup.
Use a Home Assistant backup if you need to roll back the app version and its
data together.

## Development

Use the Node version in `mise.toml` and run these commands from `apps/pv-curtailment/`.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run start:ingress
```

The integration suite runs the production web server behind a mock Home Assistant ingress proxy. The manual stack prints the ingress URL and stores its settings in `apps/pv-curtailment/data/`.

Append `/playground` to the app’s URL to preview the components with sample data.
