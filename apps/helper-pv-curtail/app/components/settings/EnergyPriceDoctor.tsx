import { Form } from "react-router";
import type { HomePriceForecast } from "../../lib/price-forecast";
import type { PriceConfig } from "../../lib/prices";
import AppPageLink from "../AppPageLink";
import { hintStyle } from "../form";

export default function EnergyPriceDoctor({
  config,
  discovery,
  forecast,
}: {
  config: PriceConfig;
  discovery: {
    sensors: { id: string; fetched?: string }[];
    issue: string | null;
  };
  forecast: HomePriceForecast;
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
              {forecast.marketSensor === sensor &&
                (config.entityId ? " · Selected" : " · Automatically selected")}
              {config.entityId !== sensor && (
                <Form method="post">
                  <input
                    type="hidden"
                    name="intent"
                    value="apply-price-sensor"
                  />
                  <input type="hidden" name="entityId" value={sensor} />
                  <button type="submit">Apply</button>
                </Form>
              )}
            </li>
          ))}
        </ul>
      )}
      {config.entityId && forecast.issue && (
        <p style={hintStyle}>{forecast.issue}</p>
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
