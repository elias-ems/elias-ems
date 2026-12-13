import {
  requestPriceTick,
  syncControlLoop,
  withSettingsLock,
} from "./lib/control-loop.server";
import { startPriceRefresh } from "./lib/price-source.server";

startPriceRefresh(requestPriceTick);

// Fire and forget: nothing about serving the first request depends on this, and
// a failure here (an unreadable /data, say) must not stop the panel from coming
// up and showing why.
withSettingsLock(() => syncControlLoop()).catch((error) => {
  if (!(error instanceof Response))
    console.error("Could not start the PV curtailment loop:", error);
});

export { default, streamTimeout } from "../../../libs/app-runtime/entry.server";
