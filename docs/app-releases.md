# Home Assistant app releases

The root `repository.yaml` describes the shared catalog. Each app manifest has
its own slug and version. Keep the repository URL and slugs stable because
Supervisor uses both to identify installations.

## Superstroom

Use `superstroom-v<version>` tags and the `ghcr.io/superstroom/superstroom` image.
A release builds the preview on amd64 and aarch64. The workflow updates the
catalog version only after publishing the multi-architecture manifest.
Leave the manifest version alone in feature commits.

For example, after checking CI for the exact release commit:

```bash
git log --format='- %s' ems-v1.0.0-alpha.115..HEAD -- apps/superstroom libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create superstroom-v1.0.0-alpha.116 --target "$(git rev-parse HEAD)" \
  --title "Superstroom 1.0.0-alpha.116" --notes-file /path/to/notes.md --prerelease
```

## Superstroom PV Curtailment

CI builds the PV app image on amd64 and aarch64 and runs its ingress
integration suite against each image. Use
`pv-curtailment-v<version>` tags. A PV release publishes its own image to
`ghcr.io/superstroom/pv-curtailment`. The workflow pulls the published tag for
both platforms before updating the PV app's `image` and `version` on main.
PV tags skip the Superstroom preview image workflow.

Leave the catalog manifest alone in feature commits. After checking CI for the
exact release commit, create the release from that commit:

```bash
git log --format='- %s' pv-curtail-helper-v0.1.54..HEAD -- apps/pv-curtailment libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create pv-curtailment-v0.1.55 --target "$(git rev-parse HEAD)" \
  --title "Superstroom PV Curtailment 0.1.55" --notes-file /path/to/notes.md --latest=false
```

## Upgrading older installations

The Superstroom catalog has a new URL and new app slugs. Export both
settings files before installing the replacements. Keep the files private.
Follow the [dashboard restore steps](../apps/superstroom/README.md) and
the [PV migration steps](../apps/pv-curtailment/README.md#migrate-an-existing-installation)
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
