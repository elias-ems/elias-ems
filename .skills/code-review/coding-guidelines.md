# Coding guidelines

- [ ] Prefer `async`/`await` over `.then()` in new or changed code. Keep
      independent operations concurrent and preserve error handling. For
      streaming loaders, return pending promises so the page can render early.
