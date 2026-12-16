import { CopyDiagnostics, useDiagnostics } from "@ui/Diagnostics";
import {
  NavLink,
  Outlet,
  isRouteErrorResponse,
  useHref,
  useRouteError,
} from "react-router";
import { AppDocument, AppHeader } from "@ui/AppShell";
import "../style.css";

export const headers = () => ({ "Cache-Control": "no-cache" });

export function Layout({ children }) {
  useDiagnostics("superstroom");
  const icon = useHref("/icon.svg");
  const logo = useHref("/logo.svg");
  return (
    <AppDocument icon={icon}>
      <AppHeader logo={logo} PageLink={NavLink} />
      <main>{children}</main>
    </AppDocument>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <>
      <title>Superstroom</title>
      <h1>{missing ? "Page not found" : "Internal Server Error"}</h1>
      <button
        className="diagnostic-action"
        type="button"
        onClick={() => window.location.reload()}
      >
        Try again
      </button>
      <CopyDiagnostics error={error} />
    </>
  );
}
