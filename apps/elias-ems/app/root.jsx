import {
  Links,
  NavLink,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useHref,
  useRouteError,
} from "react-router";
import "../style.css";

export const headers = () => ({ "Cache-Control": "no-cache" });

export function Layout({ children }) {
  const icon = useHref("/icon.svg");
  const logo = useHref("/logo.svg");
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <link rel="icon" href={icon} type="image/svg+xml" />
        <Links />
      </head>
      <body>
        <header className="app-header">
          <img
            className="app-header-logo"
            src={logo}
            alt="Elias EMS"
            width="128"
            height="32"
          />
          <nav aria-label="Main">
            <NavLink to="/" end>
              Home
            </NavLink>
            <NavLink to="/diagnostics">Diagnostics</NavLink>
            <NavLink to="/settings">Settings</NavLink>
          </nav>
        </header>
        <main>{children}</main>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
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
