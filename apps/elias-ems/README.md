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

## Grid tariffs

In **Diagnostics → Doctor**, choose **Import grid tariffs from evcc**.
You can also open **Settings → Grid tariffs** directly. Paste the `grid`
and `feedin` definitions from evcc's tariff YAML, preview the result at
€0.10/kWh, and save. For example:

```yaml
tariffs:
  grid:
    type: template
    charges: 0.05
    tax: 0.06
    formula: (price + charges) * (1 + tax)
  feedin:
    type: fixed
    price: 0.035
```

This imports fixed rates, constant charges and tax, and arithmetic formulas
using `price`, `charges`, `tax`, `math.Min`, and `math.Max`. Use the same
spot market and currency as the EPEX Predictor sensor. Time-based tariffs and
Go formulas with statements or time rules are unsupported.

After saving, switch between **Market**, **Import**, and **Export** on the
Energy chart. Import and Export apply your saved tariff to each available
EPEX Predictor price slot, including recorded market prices. The chart
remembers your selection in the browser. Re-import the definitions when
the evcc tariff changes.
