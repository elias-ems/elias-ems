# Home Assistant app coding standards

## HA-SETTINGS-001 · Show Save only for pending edits

Applies to settings forms in Home Assistant apps that require an explicit save.

- Hide Save on load and whenever the editable values match the last saved values.
- Show Save when the user changes a value. Hide it again if they revert all edits.
- During submission, show a disabled **Saving…** button.
- After a successful save, use the saved values as the new baseline and hide Save.
- After a failed save, preserve the edits and let the user retry.

During review, exercise the initial, edited, reverted, saving, saved, and failed
states for any new or materially changed settings form.

See the settings forms in the
[PV curtailment helper](../../../apps/helper-pv-curtail/app/components/settings/CurtailmentSection.tsx)
and the [Elias EMS preview](../../../apps/elias-ems/server.mjs).
and the [Elias EMS energy prices form](../../../apps/elias-ems/server.mjs) implement this behavior.
