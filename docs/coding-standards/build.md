# Build coding standards

## BUILD-NODE-001 · Keep Node versions aligned

During review, check that local development, CI tests, and both release images
use the exact Node version pinned in [mise.toml](../../mise.toml). If the pin
changes, check that the [Elias EMS Dockerfile](../../apps/elias-ems/Dockerfile)
and the [PV helper release Dockerfile](../../apps/helper-pv-curtail/Dockerfile.image)
are updated in the same change. Verify the build and runtime stages, the PV
helper's `@types/node` major, and the app test and release image build results.

The [PV helper 0.1.30 source recipe](../../apps/helper-pv-curtail/Dockerfile)
rebuilds that historical release with its original Node 24 runtime.
