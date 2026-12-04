# Elias EMS

A Home Assistant preview with Home, Diagnostics, and Settings screens.
It does not run battery or PV controllers. For price-based PV control,
install Elias-ems PV Curtailment from the same app store repository.

## Energy prices

When Home Assistant has EPEX Predictor configured, Home displays the
integration's EUR/kWh price series. Published slots are marked separately
from predictions. The default chart covers today and tomorrow in Home
Assistant's time zone. Use the **Previous day** and **Next day** arrows to move the
two-day window without refreshing Home. Gaps stay blank, including the hours
outside a partial forecast day.
