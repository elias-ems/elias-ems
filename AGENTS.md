# Superstroom

The root `repository.yaml` describes the Home Assistant catalog. Each app owns
its manifest, Dockerfile, and tests under `apps/`. Use the names and paths in
[Brand](docs/brand.md). Keep the catalog URL, app slugs, image names and
release tag prefixes stable.

See [architecture](docs/architecture.md), [roadmap](docs/roadmap.md),
[app releases](docs/app-releases.md), and
[Home Assistant app standards](docs/coding-standards/home-assistant/app.md).

## Development

Before finishing work, follow the [code review skill](.skills/code-review/SKILL.md).

`mise install` installs the versions pinned in `mise.toml`.

Run the Superstroom route tests from the root:

```sh
npm --prefix apps/superstroom ci
npm --prefix apps/superstroom test
docker build -f apps/superstroom/Dockerfile .
```

Edit shared UI in `libs/ui/`. Both release images use the repository root as
their Docker build context.

Run the PV app checks from `apps/pv-curtailment/`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
# From the repository root
docker build -f apps/pv-curtailment/Dockerfile .
```

Use `npm run start:ingress` in the PV app directory for a manual test behind
the mock Home Assistant ingress proxy.

## Home Assistant ingress

Home Assistant proxies the app under a per-session prefix. Preserve the
PV app's React Router basename and asset URL handling in
[server.js](apps/pv-curtailment/server.js). Test ingress changes through the
mock proxy. The Superstroom server also uses the ingress prefix to build links and
serve client assets. Keep both apps accessible from the Home Assistant panel.

## CI

[CI](.github/workflows/ci.yml) runs both apps' tests on every pull request. The
PV app also builds on amd64 and aarch64. The
[Superstroom image workflow](.github/workflows/superstroom-image.yml) checks preview
image changes. The preview and
[Superstroom PV Curtailment image workflow](.github/workflows/pv-curtailment-image.yml)
publish their respective releases to GHCR before updating the catalog version.

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

Install the Superstroom dev dependencies and use the Node version from
`mise.toml`. The forecast oracle uses Node's Temporal API as its reference.
The gap runner creates a temporary package for the app and shared library
and prints a report path outside the checkout.

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `apps/superstroom/node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `apps/superstroom/node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `apps/superstroom/node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `apps/superstroom/node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md` in
  full.
- Run `npm --prefix apps/superstroom run lint:oracles` after editing an oracle or
  the code it owns. Fix every report. Do not disable a rule.
- Oracle files: ``apps/superstroom/test/*.oracle.test.mjs``. Gap check: ``npm --prefix apps/superstroom run test:oracles``.

<!-- END @tanstack/oracles -->
