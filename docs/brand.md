# App names

Use these names in the Home Assistant catalog and sidebar, page titles,
documentation, release titles and release notes.

| Display name | Source directory | Home Assistant slug | Release tag |
| --- | --- | --- | --- |
| Elias-ems | [apps/ems](../apps/ems/) | `ems` | `ems-v<version>` |
| Elias-ems PV curtailment | [apps/pv-curtailment](../apps/pv-curtailment/) | `pv-curtail-helper` | `pv-curtail-helper-v<version>` |

Keep the hyphen in **Elias-ems**. Capitalize **PV** and use lowercase
**curtailment**. After the first mention, “the app” or “the PV app” works
when the context is clear.

For GitHub releases, append a space and the version to the display name,
as in **Elias-ems 1.0.0-alpha.114** and **Elias-ems PV curtailment 0.1.53**.
See [App releases](app-releases.md) for the publishing steps.

The PV app's directory differs from its slug. Keep the existing slug,
container image, backup format and automation event names so users can
update in place. Keep historical tags and links intact.
