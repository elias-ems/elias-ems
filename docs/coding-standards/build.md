# Build coding standards

## BUILD-NODE-001 · Keep Node versions aligned

During review, check that local development, CI tests, and both release images
use the exact Node version pinned in [mise.toml](../../mise.toml). If the pin
changes, check that the [Superstroom Dockerfile](../../apps/superstroom/Dockerfile)
and the [Superstroom PV Curtailment Dockerfile](../../apps/pv-curtailment/Dockerfile)
are updated in the same change. Verify the build and runtime stages, the PV
app's `@types/node` major, and the app test and release image build results.
