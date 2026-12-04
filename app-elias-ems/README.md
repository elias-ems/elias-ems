# Elias EMS

A Home Assistant preview with Home, Diagnostics, and Settings screens.
It does not run battery or PV controllers. For price-based PV control,
install Elias-ems PV Curtailment from the same app store repository.

## Energy prices

When Home Assistant has EPEX Predictor configured, Home displays the
integration's EUR/kWh price series. Published slots are marked separately
from predictions. The default chart covers today and tomorrow in Home
Assistant's time zone. Use **Forecast window** to view a later day when
the integration has data for it. Gaps stay blank, including the hours
outside a partial forecast day.
