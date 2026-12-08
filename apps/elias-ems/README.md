# Elias EMS

A Home Assistant preview with Home, Diagnostics, and Settings screens.
It does not run battery or PV controllers. For price-based PV control,
install Elias-ems PV Curtailment from the same app store repository.

## Energy

When Home Assistant has EPEX Predictor configured, Home displays the
integration's EUR/kWh price series with solid lines for published slots and
dashed lines for predictions. The left axis shows solar forecast and recorded
household usage in kWh. The right axis shows prices in €/kWh. The lowest and highest available price for each day are labeled on the line. Earlier published prices can come from Recorder
when EPEX Predictor has rolled them out of its current price list. Usage, measured
solar, and the hatched solar forecast overlap in the same hourly bar so their
heights can be compared from zero. Hover, tap, or focus a price slot or bar to
see its readings nearby. The chart starts with today and tomorrow on wide screens and today on phones,
using Home Assistant's time zone. On phones, the side scales are hidden so the plot
can use the full card width. Use the **Previous day** and **Next day** arrows to move the
window one day at a time without refreshing Home. Gaps stay blank, including the hours
outside a partial forecast day.

Open **Diagnostics → Doctor** to review dependency checks and discover EPEX
Predictor sensors through Home Assistant's entity
registry, including sensors with renamed entity IDs. Select **Apply** beside
a discovered price sensor to save it. You can also enter its entity ID in
**Settings → Energy prices**. Clear the setting to return to automatic
discovery. If a saved entity ID changes, apply the newly discovered ID.

## evcc tariffs

Under **Settings → evcc tariffs**, enter the evcc URL reachable from Home
Assistant, such as `http://homeassistant.local:7070` for an installation
that exposes evcc on that address. The Energy chart's **Export** and **Import**
views read evcc's configured feed-in and grid tariffs in EUR/kWh. **Market**
uses the Home Assistant price integration. The browser remembers which view
you select. Slots missing from a source appear as gaps.
