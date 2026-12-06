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

The [PV curtailment helper settings form](../../../app-helper-pv-curtail/app/components/settings/CurtailmentSection.tsx)
is the reference. The [Elias EMS preview's Energy prices form](../../../app-elias-ems/server.mjs)
currently always shows Save and is a known gap.
