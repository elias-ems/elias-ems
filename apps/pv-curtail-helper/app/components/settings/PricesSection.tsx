import { chartCache } from "@ui/chartCache";
import { SaveButton } from "@ui/SaveButton";
import { useEffect } from "react";
import { useHref, useNavigation } from "react-router";
import type { PriceConfig } from "../../lib/prices";
import type { SettingsActionData } from "../../lib/settings-form";
import { failureFor, succeededFor } from "../../lib/settings-form";
import AppPageLink from "../AppPageLink";
import Field from "../Field";
import { formStyle, hintStyle } from "../form";
import Section from "./Section";
import TrackedSettingsForm from "./TrackedSettingsForm";

export default function PricesSection({
  config,
  marketIssue,
  feedInDetail,
  actionData,
}: {
  config: PriceConfig;
  marketIssue: string | null;
  feedInDetail: string;
  actionData?: SettingsActionData;
}) {
  const navigation = useNavigation();
  const errors = failureFor(actionData, "prices")?.errors ?? {};
  const saved = succeededFor(actionData, "prices");
  const endpoint = useHref("/api/price-forecast");
  useEffect(() => {
    if (saved) chartCache(endpoint, "prices").clear();
  }, [endpoint, saved]);
  const isSaving =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "prices-save";

  return (
    <Section
      id="price-settings"
      title="Prices"
      description="Market prices come from Home Assistant. EVCC provides tariffs and the feed-in rate used for curtailment."
    >
      <TrackedSettingsForm
        method="post"
        style={{ ...formStyle, marginTop: "1rem" }}
        savedAction={saved ? actionData : undefined}
        actions={(changed) =>
          (changed || isSaving) && (
            <div>
              <SaveButton
                className="primary-button"
                saving={isSaving}
                label="Save prices"
              />
            </div>
          )
        }
      >
        <input type="hidden" name="intent" value="prices-save" />
        <Field
          name="entityId"
          label="Home Assistant price sensor"
          defaultValue={config.entityId}
          error={errors.entityId}
          hint="Leave empty to discover an EPEX Predictor sensor automatically."
        />
        <Field
          name="evccUrl"
          label="EVCC URL"
          placeholder="http://homeassistant.local:7070"
          defaultValue={config.evccUrl}
          error={errors.evccUrl}
          hint="Use the address reachable from the helper."
        />
        {saved && <p role="status">Price settings saved.</p>}
        {marketIssue && <p style={hintStyle}>{marketIssue}</p>}
        <p style={hintStyle}>{feedInDetail}</p>
        <AppPageLink to="/health">Check price sources in Doctor</AppPageLink>
      </TrackedSettingsForm>
    </Section>
  );
}
