---
name: architecture-review
description: Review how the two Home Assistant apps are structured and reconcile the architecture and roadmap with the code.
---

Review current `main` and any open architecture review PR before making
changes. Compare [architecture](../../../docs/architecture.md) and
[roadmap](../../../docs/roadmap.md) with the app entry points, app manifests,
and release workflow. Focus on Home Assistant ingress, settings and control
boundaries, and whether each app can still build and release independently.

Keep the docs aligned with the implementation and report larger changes as
findings. If edits are needed, update the existing architecture review PR or
open one with the evidence and verification performed. Use the checks in
[AGENTS.md](../../../AGENTS.md) for any code changes.
