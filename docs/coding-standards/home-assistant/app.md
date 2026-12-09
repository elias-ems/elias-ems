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
and the [Elias EMS energy prices form](../../../apps/elias-ems/app/routes/settings.jsx).

## HA-DOCTOR-001 · Surface actionable required checks in Settings

Applies to the Doctor card in Elias EMS and the PV curtailment helper.

- Show Doctor at the top of Settings only while at least one required check is
  unresolved and the user can take a concrete step to move it forward now.
  Give the user a direct way to take that step.
- Hide the card from Settings once the last actionable required check is
  resolved. Optional items and checks the user cannot advance do not trigger it.
- Always show the full Doctor card in Diagnostics, including optional and
  waiting checks and the all-clear state.

## HA-ONBOARDING-001 · Guide initial setup from Home

Applies to first-time setup in Elias EMS and the PV curtailment helper.

- Show a **Finish setup** card on Home while required initial setup is
  incomplete. A brief first-visit greeting can be part of the card.
- Use the same required checks as Doctor to identify the next actionable setup
  step. Link directly to the relevant Settings section. When several steps
  remain, lead with the next one and show progress if a count is available.
- Remove the card when required setup is complete. Handle issues that arise
  later through Doctor while keeping onboarding complete.

## HA-NODE-001 · Align Node versions in development, CI, and release images

Use the exact Node version pinned in [mise.toml](../../../mise.toml) for local
development, CI tests, and both release images. When changing the pin, update
the [Elias EMS Dockerfile](../../../apps/elias-ems/Dockerfile) and the
[PV helper release Dockerfile](../../../apps/helper-pv-curtail/Dockerfile.image)
in the same change. Both the build and runtime stages must use that version.
Keep the PV helper's `@types/node` on the same major.

During review, compare the Docker base image tags with the mise pin and verify
that the app tests and release image builds pass. The
[PV helper 0.1.30 source recipe](../../../apps/helper-pv-curtail/Dockerfile)
rebuilds that historical release with its original Node 24 runtime.
