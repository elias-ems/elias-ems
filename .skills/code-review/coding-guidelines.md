# Coding guidelines

- [ ] Prefer `async`/`await` over `.then()` in new or changed code. Keep
      independent operations concurrent and preserve error handling.

## Page loading

- [ ] Keep first render fast. Await only data needed to show the page structure
      and initial content. Return slower data as promises in the React Router
      loader result so it can stream as it becomes available.
- [ ] Use `<Suspense>` and `<Await>` around independently loading sections.
      Show a skeleton or loading indicator while each section waits. Handle
      failures locally so the rest of the page stays usable.
- [ ] Home Assistant hides the iframe until the document finishes loading.
      For slow ingress loads, follow the pattern in `libs/ui/ingress.ts` to
      send the initial HTML promptly and fetch live data after hydration.

## Charts

- [ ] For chart changes, follow the [chart checklist](charts.md).
