---
name: update-dependencies
description: Update npm dependencies for Superstroom PV Curtailment and verify the result.
---

Use the existing update-dependencies PR if one is open. Start from current
`main` and keep dependency changes in the PV app's manifest and lockfile.

From `apps/pv-curtailment/`, run `npm outdated` and review release notes
for breaking changes. Keep the React Router packages aligned and keep
`@types/node` aligned with the image runtime major in the Dockerfile.

After updating, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run test:integration`, then run
`docker build -f apps/pv-curtailment/Dockerfile .` from the repository root. Summarize the dependency
changes and checks in the PR and report any checks that could not run.
