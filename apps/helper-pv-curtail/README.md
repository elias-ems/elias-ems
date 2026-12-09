# Elias-ems PV Curtailment

A standalone Home Assistant app for price-based solar curtailment.

Elias-ems PV Curtailment uses the grid meter, PV power readings, and your export tariff to decide how much your arrays should generate. It keeps the curtailment strategies, modulating and stepped inverter modes, optional battery and EV inputs, and decision logs from [elias-ems](https://github.com/elias-ems/elias-ems).

## Install

Using Claude or Codex with HA-MCP? Follow the [agent onboarding runbook](docs/ha-mcp-pv-onboarding.md).

1. In Home Assistant, add `https://github.com/elias-ems/elias-ems` to the app store repositories.
2. Install **Elias-ems PV Curtailment**, start it, and open its web UI. Home Assistant builds the image locally on amd64 or aarch64.
3. In **Settings**, choose a signed grid power sensor in watts (positive for import), then add each PV array's current power sensor. For arrays you want to limit, enable curtailment on the array and enter its inverter's rated AC output in watts.
4. In **Settings → Prices**, choose your market source and tariff formulas, or use your EVCC feed-in tariff. A threshold of zero curtails when exporting costs money.
5. Follow **Finish setup** on Home, and open **Diagnostics → Doctor** to review live readings and setup checks. If a grid or PV power sensor is missing or unavailable, use **Find a power sensor**, check its reading, and apply it while curtailment is disabled. Review the export price and inverter settings, then adapt the automation YAML for each array. Enable PV curtailment once the grid, price source, and inverter settings are configured. Use **Diagnostics** to check decisions and event delivery.

If you migrate an array from elias-ems, disable its old curtailment first, then update the automation's event trigger to the new name shown in Settings. Renaming an array can change that name. If you already use the standalone app, update any inverter automation listening for the previous `helper_pv_curtail_` prefix as part of the upgrade.

## Migrate an existing PV helper

1. On the existing helper, open **Settings → Back up or restore settings** and
   download its JSON backup. Keep the old app and its data for rollback.
2. Install the helper from `https://github.com/elias-ems/elias-ems`. The app
   from this repository has a different Home Assistant identity and starts with
   fresh settings.
3. Start the new app and preview the JSON backup in **Settings → Back up or
   restore settings**. Compare the entities, tariffs, inverter settings, and
   curtailment state.
4. Stop the old helper and verify its inverter limits are released before
   applying the backup in the new app. Disable **Start on boot** on the old
   helper so a reboot cannot start both. Applying a backup with curtailment
   enabled can start sending events immediately.
5. Check the new app's Home and Diagnostics pages. Export its settings again
   to verify they match. Existing automations can keep their event names when
   the array settings and generated event names match the old app.

To roll back, stop the new helper and disable its **Start on boot** option,
then restore the old helper's boot option and start it. A Supervisor backup
belongs to the old app identity and is useful for recovering that installation.

## Price sources

For formula-based tariffs, select **EPEX Predictor** to fetch market prices directly, or **Home Assistant · EPEX Predictor** to read an existing integration sensor. In **Diagnostics → Doctor**, choose a discovered HA sensor and bidding zone, or enter the entity ID in **Settings → Prices**. The helper checks market intervals against published day-ahead prices from [Energy-Charts](https://api.energy-charts.info/) before using your export formula. Enter the import and export formulas from your electricity contract.

To preview EVCC tariffs, save the **EVCC URL** reachable from the helper and leave **Market price with formulas** selected for curtailment. Home can now show EVCC’s Import and Export tariffs alongside the selected Market source. Compare the feed-in rate in Home with EVCC, then select **EVCC feed-in tariff** under **Tariff source for curtailment** to use that rate as-is. EVCC must return a current EUR feed-in interval. EVCC-only setups can leave the market source unconfigured.

Home charts today and tomorrow, including forecasts and available historical prices. Doctor shows the export price actually used for curtailment. When a current, eligible export price is unavailable, the helper releases PV limits. Price interval changes trigger decisions independently of meter updates.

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
before selecting **Apply backup**. Applying may release existing PV limits and
start curtailment with the restored settings. Check that the entity IDs and
inverter automations match the Home Assistant installation receiving the backup.
Use a Home Assistant backup if you need to roll back the app version and its
data together.

## Development

Use the Node version in `mise.toml` and run these commands from `apps/helper-pv-curtail/`.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run start:ingress
```

The integration suite runs the production web server behind a mock Home Assistant ingress proxy. The manual stack prints the ingress URL and stores its settings in `apps/helper-pv-curtail/data/`.

Append `/playground` to the app’s URL to preview the components with sample data.
