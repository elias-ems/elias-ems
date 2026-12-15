# Home Assistant app releases

The root `repository.yaml` describes the shared catalog. Each app manifest has
its own slug and version. Keep the repository URL and slugs stable because
Supervisor uses both to identify installations.

## Elias-ems

Use `ems-v<version>` tags and the `ghcr.io/elias-ems/ems` image.
A release builds the preview on amd64 and aarch64. The workflow updates the
catalog version only after publishing the multi-architecture manifest.
Leave the manifest version alone in feature commits.

For example, after checking CI for the exact release commit:

```bash
git log --format='- %s' ems-v1.0.0-alpha.114..HEAD -- apps/ems libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create ems-v1.0.0-alpha.115 --target "$(git rev-parse HEAD)" \
  --title "Elias-ems 1.0.0-alpha.115" --notes-file /path/to/notes.md --prerelease
```

## Elias-ems PV curtailment

CI builds the PV app image on amd64 and aarch64 and runs its ingress
integration suite against each image. Use
`pv-curtail-helper-v<version>` tags. A PV release publishes its own image to
`ghcr.io/elias-ems/pv-curtail-helper`. The workflow pulls the published tag for
both platforms before updating the PV app's `image` and `version` on main.
PV tags skip the Elias-ems preview image workflow.

Leave the catalog manifest alone in feature commits. After checking CI for the
exact release commit, create the release from that commit:

```bash
git log --format='- %s' pv-curtail-helper-v0.1.53..HEAD -- apps/pv-curtailment libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create pv-curtail-helper-v0.1.54 --target "$(git rev-parse HEAD)" \
  --title "Elias-ems PV curtailment 0.1.54" --notes-file /path/to/notes.md --latest=false
```

## Upgrading older installations

The directory change to `apps/pv-curtailment` keeps the same Home Assistant
slug. Existing `pv-curtail-helper` installations update in place.

Only installations using the earlier `elias-ems` or `helper-pv-curtail` slugs
need a transfer. Export settings from each old app before installing its
replacement. Use [Elias-ems 1.0.0-alpha.113](https://github.com/elias-ems/elias-ems/releases/tag/v1.0.0-alpha.113)
for the old energy dashboard's export. Keep the JSON files private.
Follow the [PV migration steps](../apps/pv-curtailment/README.md#migrate-an-existing-installation)
to avoid running two controllers.

If GHCR creates the package as private on first publication, make the
package public and rerun the failed catalog job. The
workflow leaves the catalog unchanged until both anonymous pulls succeed.

## Release notes

Use the [brand guide](brand.md) for release titles and app names.
Use the previous tag for the same app and the app's folder as the starting
point. Turn the relevant conventional commit subjects into user-facing
bullets. Include breaking changes, configuration changes, and migration
steps where applicable. Skip version-only commits and include shared changes
only when they affect that app. Repository-wide generated notes can mix both
apps because they use the same release list.

For a release range spanning the directory move, include the former folder
path as an additional pathspec when collecting commits.
