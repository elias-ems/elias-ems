---
name: update-dependencies
description: Update npm dependencies for the PV curtailment helper and verify the result.
---

Use the existing update-dependencies PR if one is open. Start from current
`main` and keep dependency changes in the helper's manifest and lockfile.

From `apps/helper-pv-curtail/`, run `npm outdated` and review release notes
for breaking changes. Keep the React Router packages aligned and keep
`@types/node` on Node 24, the image runtime major. The Elias EMS app has no
npm dependencies.

After updating, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run test:integration`, and `docker build .`. Summarize the dependency
changes and checks in the PR and report any checks that could not run.
