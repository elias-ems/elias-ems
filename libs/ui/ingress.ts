import { useEffect, useRef } from "react";
import { useRevalidator } from "react-router";

export function isIngressDocument(request: Request) {
  return (
    request.headers.has("X-Ingress-Path") &&
    request.headers.get("Accept")?.includes("text/html")
  );
}

// Home Assistant hides the iframe until the entire document has loaded.
export function useIngressData(pending: boolean) {
  const { revalidate } = useRevalidator();
  const started = useRef(false);
  useEffect(() => {
    if (!pending || started.current) return;
    started.current = true;
    void revalidate();
  }, [pending, revalidate]);
}
