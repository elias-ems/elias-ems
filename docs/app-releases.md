# Home Assistant app releases

The root `repository.yaml` describes the shared catalog. Each app manifest has
its own slug and version. Keep the repository URL and slugs stable because
Supervisor uses both to identify installations.

## Elias EMS preview

Keep existing `v<version>` tags and the `ghcr.io/elias-ems/elias-ems` image.
A release builds the preview on amd64 and aarch64. The workflow updates the
catalog version only after publishing the multi-architecture manifest.
Leave the manifest version alone in feature commits.

For example, after checking CI for the exact release commit:

```bash
git log --format='- %s' v1.0.0-alpha.67..HEAD -- apps/elias-ems libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create v1.0.0-alpha.68 --target "$(git rev-parse HEAD)" \
  --title "Elias ems 1.0.0-alpha.68" --notes-file /path/to/notes.md --prerelease
```

## PV helper

CI builds the helper release image on amd64 and aarch64 and runs its ingress
integration suite against each image. Keep the existing
`helper-pv-curtail-v<version>` tags. A helper release publishes its own image to
`ghcr.io/elias-ems/helper-pv-curtail`. The workflow pulls the published tag for
both platforms before updating the helper's `image` and `version` on main.
Helper tags skip the Elias EMS preview image workflow.

Leave the catalog manifest alone in feature commits. After checking CI for the
exact release commit, create the release from that commit:

```bash
git log --format='- %s' helper-pv-curtail-v0.1.30..HEAD -- apps/helper-pv-curtail libs/ui libs/energy-prices libs/home-assistant libs/app-runtime
gh release create helper-pv-curtail-v0.1.31 --target "$(git rev-parse HEAD)" \
  --title "PV Curtailment 0.1.31" --notes-file /path/to/notes.md --latest=false
```

Before the first public release, confirm a source-to-image update in a disposable
Home Assistant instance with an existing 0.1.30 installation and settings.
Use a test catalog and a prebuilt candidate image in a registry reachable from
that instance. Confirm the app upgrades in place and retains its persisted
settings and ingress panel. The catalog continues serving pinned 0.1.30 source
through the helper's `Dockerfile` until the first prebuilt release succeeds.

If GHCR creates the package as private on first publication, make the
`helper-pv-curtail` package public and rerun the failed catalog job. The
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
