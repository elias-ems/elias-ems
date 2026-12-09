# Build coding standards

## BUILD-NODE-001 · Keep Node versions aligned

Use the exact Node version pinned in [mise.toml](../../mise.toml) for local
development, CI tests, and both release images. When changing the pin, update
the [Elias EMS Dockerfile](../../apps/elias-ems/Dockerfile) and the
[PV helper release Dockerfile](../../apps/helper-pv-curtail/Dockerfile.image)
in the same change. Both the build and runtime stages must use that version.
Keep the PV helper's `@types/node` on the same major.

During review, compare the Docker base image tags with the mise pin and verify
that the app tests and release image builds pass. The
[PV helper 0.1.30 source recipe](../../apps/helper-pv-curtail/Dockerfile)
rebuilds that historical release with its original Node 24 runtime.
