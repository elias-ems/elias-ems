import { Form } from "react-router";
import type { HomePriceForecast } from "../../lib/price-forecast";
import { PRICE_REGIONS, type PriceConfig } from "../../lib/prices";
import AppPageLink from "../AppPageLink";
import { hintStyle, inputStyle } from "../form";

export default function EnergyPriceDoctor({
  config,
  discovery,
  forecast,
  enabled,
}: {
  config: PriceConfig;
  discovery: {
    sensors: { id: string; fetched?: string }[];
    issue: string | null;
  };
  forecast: HomePriceForecast;
  enabled: boolean;
}) {
  return (
    <section>
      <h3>Energy price sources</h3>
      <p style={hintStyle}>
        {discovery.issue ?? "Home Assistant EPEX Predictor sensors"}
      </p>
      {discovery.sensors.length > 0 && (
        <ul>
          {discovery.sensors.map(({ id: sensor, fetched }) => (
            <li key={sensor}>
              <code>{sensor}</code>
              {fetched && (
                <>
                  {" "}
                  · Last fetched <time dateTime={fetched}>{fetched}</time>
                </>
              )}
              {config.source === "ha-epex-predictor" &&
              config.entityId === sensor
                ? " · Selected"
                : !enabled && (
                    <Form method="post">
                      <input
                        type="hidden"
                        name="intent"
                        value="apply-price-sensor"
                      />
                      <input type="hidden" name="entityId" value={sensor} />
                      <select
                        name="region"
                        aria-label={`Bidding zone for ${sensor}`}
                        defaultValue={config.region}
                        required
                        style={{ ...inputStyle(false), width: "auto" }}
                      >
                        <option value="">Select a bidding zone</option>
                        {Object.entries(PRICE_REGIONS).map(([code, name]) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </select>{" "}
                      <button type="submit">Apply</button>
                    </Form>
                  )}
            </li>
          ))}
        </ul>
      )}
      <p style={hintStyle}>
        {forecast.tariffs
          ? `EVCC import · ${forecast.tariffs.import.issue ?? "Available"}. EVCC feed-in · ${forecast.tariffs.export.issue ?? "Available"}.`
          : "Enter an EVCC URL to check grid and feed-in tariffs."}{" "}
        <AppPageLink to="/settings" section="price-settings">
          Price settings
        </AppPageLink>
      </p>
    </section>
  );
}
