import {
  NavLink,
  Outlet,
  isRouteErrorResponse,
  useHref,
  useRouteError,
} from "react-router";
import { AppDocument, AppHeader } from "../../helper-pv-curtail/app/shared/AppShell";
import "../style.css";

export const headers = () => ({ "Cache-Control": "no-cache" });

export function Layout({ children }) {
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
      <title>Elias EMS</title>
      <h1>{missing ? "Page not found" : "Internal Server Error"}</h1>
    </>
  );
}
