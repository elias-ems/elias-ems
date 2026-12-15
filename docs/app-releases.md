# Home Assistant app releases

The root `repository.yaml` describes the shared catalog. Each app manifest has
its own slug and version. Keep the repository URL and slugs stable because
Supervisor uses both to identify installations.

## Elias EMS preview

Use `ems-v<version>` tags and the `ghcr.io/elias-ems/ems` image.
A release builds the preview on amd64 and aarch64. The workflow updates the
catalog version only after publishing the multi-architecture manifest.
Leave the manifest version alone in feature commits.

For example, after checking CI for the exact release commit:

```bash
git log --format='- %s' v1.0.0-alpha.112..HEAD -- apps/ems libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create ems-v1.0.0-alpha.114 --target "$(git rev-parse HEAD)" \
  --title "Elias EMS 1.0.0-alpha.114" --notes-file /path/to/notes.md --prerelease
```

## PV helper

CI builds the helper release image on amd64 and aarch64 and runs its ingress
integration suite against each image. Use
`pv-curtail-helper-v<version>` tags. A helper release publishes its own image to
`ghcr.io/elias-ems/pv-curtail-helper`. The workflow pulls the published tag for
both platforms before updating the helper's `image` and `version` on main.
Helper tags skip the Elias EMS preview image workflow.

Leave the catalog manifest alone in feature commits. After checking CI for the
exact release commit, create the release from that commit:

```bash
git log --format='- %s' helper-pv-curtail-v0.1.52..HEAD -- apps/pv-curtail-helper libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create pv-curtail-helper-v0.1.53 --target "$(git rev-parse HEAD)" \
  --title "PV Curtailment 0.1.53" --notes-file /path/to/notes.md --latest=false
```

## Alpha migration

Release the backup feature under the old EMS slug before merging the rename.
Export both apps from Settings and keep the JSON files private. The manifests
retain the old slugs and images until each release job verifies both platforms.
Publish the helper first so EMS can discover it under its new slug.

Install each replacement as a new app. Stop the old helper before starting
the replacement to avoid duplicate control. Import each file into its matching
app, verify sensor readings, automations and inverter limits, then enable
curtailment. Keep the old apps stopped until verification is complete.

If GHCR creates the package as private on first publication, make the
package public and rerun the failed catalog job. The
workflow leaves the catalog unchanged until both anonymous pulls succeed.

## Release notes

Use the previous tag for the same app and the app's folder as the starting
point. Turn the relevant conventional commit subjects into user-facing
bullets. Include breaking changes, configuration changes, and migration
steps where applicable. Skip version-only commits and include shared changes
only when they affect that app. Repository-wide generated notes can mix both
apps because they use the same release list.

For a release range spanning the directory move, include the former folder
path as an additional pathspec when collecting commits.
