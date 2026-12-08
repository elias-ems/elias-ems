import type { ComponentType, ReactNode } from "react";
import { Links, Scripts, ScrollRestoration } from "react-router";
import "./app-shell.css";

type PageLinkProps = {
  to: "/" | "/diagnostics" | "/settings";
  end?: boolean;
  children: ReactNode;
};

export function AppHeader({
  logo,
  PageLink,
}: {
  logo: string;
  PageLink: ComponentType<PageLinkProps>;
}) {
  return (
    <header className="app-header">
      <img
        className="app-header-logo"
        src={logo}
        alt="Elias EMS"
        width={128}
        height={32}
      />
      <nav aria-label="Main">
        <PageLink to="/" end>
          Home
        </PageLink>
        <PageLink to="/diagnostics">Diagnostics</PageLink>
        <PageLink to="/settings">Settings</PageLink>
      </nav>
    </header>
  );
}

export function AppDocument({
  icon,
  head,
  children,
}: {
  icon: string;
  head?: ReactNode;
  children: ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <link rel="icon" type="image/svg+xml" href={icon} />
        {head}
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
