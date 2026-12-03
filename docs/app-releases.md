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
git log --format='- %s' v1.0.0-alpha.67..HEAD -- app-elias-ems
gh release create v1.0.0-alpha.68 --target "$(git rev-parse HEAD)" \
  --title "Elias EMS 1.0.0-alpha.68" --notes-file /path/to/notes.md --prerelease
```

Include the change from the full controller to the Hello World preview in the
first preview release notes. The preview leaves app data in place and has no
battery or PV control loop.

## PV helper

The helper carries its own Dockerfile. Supervisor builds it from source on
the target machine. GitHub Actions also builds it on amd64 and aarch64.
Importing the helper makes its current version available for a fresh install.
For later releases, verify the helper and increment its manifest version in a
dedicated release commit. Publish the release from that same commit:

```bash
git log --format='- %s' helper-pv-curtail-v0.1.20..HEAD -- app-helper-pv-curtail
gh release create helper-pv-curtail-v0.1.21 --target "$(git rev-parse HEAD)" \
  --title "PV Curtailment 0.1.21" --notes-file /path/to/notes.md --latest=false
```

For the first consolidated helper release, use
`helper-pv-curtail-v0.1.20` and describe the new catalog and settings
migration. The helper tag does not trigger an Elias EMS image build.

## Release notes

Use the previous tag for the same app and the app's folder as the starting
point. Turn the relevant conventional commit subjects into user-facing
bullets. Include breaking changes, configuration changes, and migration
steps where applicable. Skip version-only commits and include shared changes
only when they affect that app. Repository-wide generated notes can mix both
apps because they use the same release list.
