import type { CSSProperties } from "react";
import brandLogo from "../assets/elias-ems-dark.svg?inline";
import brandIcon from "../assets/elias-ems-icon.svg?inline";
import AppPageLink from "./AppPageLink";

const headerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  // Matches the height of Home Assistant's own app bar, so the add-on's bar
  // lines up with HA's when HA shows one (narrow layouts, where the panel gets
  // a header with the sidebar's menu button).
  height: 64,
  background: "var(--color-header-bg)",
  color: "var(--color-header-text)",
  // Above the autocomplete's suggestion popover, which sits at 10.
  position: "sticky",
  top: 0,
  zIndex: 20,
};

const titleStyle: CSSProperties = {
  fontWeight: 700,
};

const navStyle: CSSProperties = {
  display: "flex",
  alignSelf: "stretch",
  marginInlineStart: "auto",
};

/**
 * A tab in the bar, underlined when it is the page you're on. The indicator is
 * an inset shadow rather than a border so that switching pages doesn't move the
 * label by the three pixels the border would occupy.
 */
const linkStyle = ({ isActive }: { isActive: boolean }): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  color: "var(--color-header-text)",
  textDecoration: "none",
  fontWeight: isActive ? 700 : 500,
  boxShadow: isActive ? "inset 0 -3px 0 var(--brand-apricot)" : "none",
});

export default function AppHeader() {
  return (
    <header className="app-header" style={headerStyle}>
      <img
        className="app-header-logo"
        src={brandLogo}
        alt="Elias EMS"
        width={128}
        height={32}
      />
      <img
        className="app-header-icon"
        src={brandIcon}
        alt="Elias EMS"
        width={28}
        height={28}
      />
      <span aria-hidden="true" className="app-header-title" style={titleStyle}>
        Elias EMS
      </span>
      <nav aria-label="Main" style={navStyle}>
        <AppPageLink to="/" end style={linkStyle}>
          Home
        </AppPageLink>
        <AppPageLink to="/diagnostics" style={linkStyle}>
          Diagnostics
        </AppPageLink>
        <AppPageLink to="/settings" style={linkStyle}>
          Settings
        </AppPageLink>
      </nav>
    </header>
  );
}
