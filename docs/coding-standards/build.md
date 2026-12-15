# Build coding standards

## BUILD-NODE-001 · Keep Node versions aligned

During review, check that local development, CI tests, and both release images
use the exact Node version pinned in [mise.toml](../../mise.toml). If the pin
changes, check that the [Elias EMS Dockerfile](../../apps/ems/Dockerfile)
and the [PV helper release Dockerfile](../../apps/pv-curtail-helper/Dockerfile)
are updated in the same change. Verify the build and runtime stages, the PV
helper's `@types/node` major, and the app test and release image build results.
