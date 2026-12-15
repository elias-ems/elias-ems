import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isRouteErrorResponse } from "react-router";

type Entry = Record<string, unknown>;
let key = "";
let events: Entry[] = [];

function record(event: string, details: Entry = {}) {
  events = [
    ...events,
    {
      time: new Date().toISOString(),
      event,
      online: navigator.onLine,
      ...details,
    },
  ].slice(-50);
  try {
    localStorage.setItem(key, JSON.stringify(events));
  } catch {
    // Keep the in-memory log when WebView storage is unavailable.
  }
}

// Exception messages and full stack URLs can contain credentials or user input.
function describe(error: unknown) {
  if (isRouteErrorResponse(error)) return { status: error.status };
  if (!(error instanceof Error)) return { type: "Unknown" };
  const messages = [
    "Failed to fetch",
    "Load failed",
    "Unexpected Server Error",
    "Timed out",
  ];
  return {
    type: /^(Type|Syntax|Reference|Range|Timeout|Abort)?Error$/.test(error.name)
      ? error.name
      : "Error",
    message: messages.includes(error.message) ? error.message : undefined,
    frames: error.stack?.match(/[\w.-]+\.js:\d+:\d+/g)?.slice(0, 6),
  };
}

function endpoint(input: RequestInfo | URL) {
  let path;
  try {
    path = new URL(input instanceof Request ? input.url : input, location.href)
      .pathname;
  } catch {
    return "invalid";
  }
  return (
    path.match(
      /\/(?:api\/(?:home|home-status|health|price-forecast|energy-forecast|doctor|power-sensors)|(?:_root|health|settings)\.data)$/,
    )?.[0] ?? "other"
  );
}

export function useDiagnostics(app: string) {
  useLayoutEffect(() => {
    key = app + ":diagnostics:v1";
    try {
      const previous = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(previous)) events = previous.slice(-50);
    } catch {
      // Storage can be blocked or malformed.
    }
    record("load", {
      app,
      version: import.meta.env.VITE_APP_VERSION ?? "local",
    });
    let hiddenAt = document.hidden ? Date.now() : undefined;
    function visibility() {
      if (document.hidden) hiddenAt = Date.now();
      else {
        record("resume", {
          hiddenMs: hiddenAt === undefined ? undefined : Date.now() - hiddenAt,
        });
        hiddenAt = undefined;
      }
    }
    document.addEventListener("visibilitychange", visibility);

    // Include React Router's own data requests as well as background polls.
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const start = performance.now();
      const elapsed = () => Math.round(performance.now() - start);
      try {
        const response = await original.call(window, input, init);
        const route = endpoint(input);
        const html = response.headers
          .get("content-type")
          ?.includes("text/html");
        if (!response.ok || (route !== "other" && html)) {
          record(response.ok ? "unexpected-html" : "http", {
            endpoint: route,
            status: response.status,
            ms: elapsed(),
          });
        }
        return response;
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          record("request", {
            endpoint: endpoint(input),
            ms: elapsed(),
            ...describe(error),
          });
        }
        throw error;
      }
    };
    return () => {
      window.fetch = original;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [app]);
}

export function CopyDiagnostics({ error }: { error?: unknown }) {
  const [fallback, setFallback] = useState("");
  const [copied, setCopied] = useState(false);
  const lastError = useRef("");
  useEffect(() => {
    if (error === undefined) return;
    const details = describe(error);
    const signature = JSON.stringify(details);
    if (lastError.current !== signature) record("route", details);
    lastError.current = signature;
  }, [error]);

  async function copy() {
    setCopied(false);
    const report = JSON.stringify(events, null, 2);
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setFallback("");
    } catch {
      setFallback(report);
    }
  }

  return (
    <div>
      <button type="button" className="diagnostic-action" onClick={copy}>
        Copy diagnostics
      </button>
      {copied && <span role="status"> Copied</span>}
      {fallback && (
        <textarea
          aria-label="Select and copy diagnostics"
          readOnly
          rows={8}
          style={{ display: "block", width: "100%" }}
          onFocus={(event) => event.target.select()}
          value={fallback}
        />
      )}
    </div>
  );
}
