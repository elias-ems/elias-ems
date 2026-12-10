import { useEffect, useRef } from "react";
import { data, Link, useLocation } from "react-router";
import { pageTitleStyle } from "../components/form";
import BatteriesSection from "../components/settings/BatteriesSection";
import CurtailmentSection from "../components/settings/CurtailmentSection";
import GridSection from "../components/settings/GridSection";
import PricesSection from "../components/settings/PricesSection";
import PvDoctorChecks from "../components/settings/PvDoctorChecks";
import PvSection from "../components/settings/PvSection";
import TitledCard from "../components/TitledCard";
import { parseBattery } from "../lib/batteries";
import {
  addBattery,
  listBatteries,
  removeBattery,
  updateBattery,
} from "../lib/batteries.server";
import {
  pauseCurtailment,
  releasePvArray,
  releasePvArrays,
  withCurtailmentPaused,
  withSettingsLock,
} from "../lib/control-loop.server";
import { parseCurtailmentConfig } from "../lib/curtailment";
import {
  readCurtailmentConfig,
  saveCurtailmentConfig,
} from "../lib/curtailment-config.server";
import { appendDiagnostic } from "../lib/diagnostics.server";
import { formatMoney } from "../lib/formatters";
import { parseGrid } from "../lib/grid";
import { readGrid, saveGrid } from "../lib/grid.server";
import {
  cachedPrices,
  forgetPriceSources,
  readHomePriceForecast,
  refreshPrices,
} from "../lib/price-source.server";
import { parsePriceConfig } from "../lib/prices";
import {
  confirmEvccFeedIn,
  readPriceConfig,
  savePriceConfig,
} from "../lib/prices.server";
import {
  DUPLICATE_PV_SLUG_ERROR,
  isCurtailable,
  parsePvEntity,
  pvSlug,
} from "../lib/pv-entities";
import {
  addPvEntity,
  listPvEntities,
  removePvEntity,
  updatePvEntity,
} from "../lib/pv-entities.server";
import { missingPvSetup, pvDoctorChecks } from "../lib/pv-onboarding";
import type { SettingsActionData } from "../lib/settings-form";
import { titleSlugClashes } from "../lib/slug";
import { useCardFlash } from "../lib/use-card-flash";
import type { Route } from "./+types/settings";

export async function loader() {
  const [pvEntities, grid, batteries, curtailment, prices, forecast] =
    await Promise.all([
      listPvEntities(),
      readGrid(),
      listBatteries(),
      readCurtailmentConfig(),
      readPriceConfig(),
      readHomePriceForecast(),
    ]);

  return {
    pvEntities,
    grid,
    batteries,
    curtailment,
    prices,
    marketIssue: forecast.issue,
    feedInDetail:
      forecast.control?.detail ??
      `Current EVCC feed-in tariff ${formatMoney(forecast.control?.price ?? null, "EUR/kWh")}.`,
  };
}

/** Null for a section's add form, the row's id when editing an existing one. */
function editedId(formData: FormData): string | null {
  const id = formData.get("id");
  return id ? String(id) : null;
}

const failed = (result: SettingsActionData) => data(result, { status: 400 });

export async function action({ request }: Route.ActionArgs) {
  let formData: FormData;
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim() ===
    "application/json"
  ) {
    const fields: unknown = await request.json().catch(() => null);
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw data("Expected a JSON object of settings fields.", { status: 400 });
    }
    formData = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      if (typeof value !== "string") {
        throw data("Settings fields must be strings.", { status: 400 });
      }
      formData.set(name, value);
    }
  } else {
    formData = await request.formData();
  }
  const intent = String(formData.get("intent") ?? "");
  if (intent === "prices-save")
    return withSettingsLock(() => savePrices(formData));
  return withCurtailmentPaused(() => settingsAction(formData, intent));
}

async function savePrices(formData: FormData) {
  const parsed = parsePriceConfig(formData);
  if (!parsed.ok) {
    return failed({ section: "prices", recordId: null, errors: parsed.errors });
  }

  const previous = await readPriceConfig();
  const saved = { section: "prices" as const, ok: true as const };
  if (previous.evccUrl === parsed.config.evccUrl) {
    await savePriceConfig(parsed.config);
    return saved;
  }

  return pauseCurtailment(
    async () => {
      const curtailment = await readCurtailmentConfig();
      if (curtailment.enabled) {
        if (!(await releasePvArrays())) {
          return failed({
            section: "prices",
            recordId: null,
            errors: {
              evccUrl:
                "Could not release PV limits. Check Diagnostics before changing EVCC.",
            },
          });
        }
        await saveCurtailmentConfig({ ...curtailment, enabled: false });
      }
      await savePriceConfig(parsed.config);
      forgetPriceSources();
      void refreshPrices(parsed.config).catch((error) =>
        appendDiagnostic("prices", "warn", String(error)),
      );
      return saved;
    },
    { releaseOnDisable: false },
  );
}

async function settingsAction(formData: FormData, intent: string) {
  switch (intent) {
    case "pv-add":
    case "pv-update": {
      const recordId = intent === "pv-update" ? editedId(formData) : null;
      const parsed = parsePvEntity(formData);
      if (!parsed.ok) {
        return failed({ section: "pv", recordId, errors: parsed.errors });
      }

      // Two arrays whose titles slugify the same way would publish to the same
      // event type and take each other's limits, with nothing anywhere
      // reporting a problem. Here rather than in `parsePvEntity` because it
      // needs every other array, which a pure model module cannot read — the
      // same rule, and the same reason, as for batteries below.
      const pvClash = titleSlugClashes(
        await listPvEntities(),
        parsed.fields.title,
        recordId,
      );
      if (pvClash) {
        return failed({
          section: "pv",
          recordId,
          errors: { title: DUPLICATE_PV_SLUG_ERROR },
        });
      }

      if (!recordId) {
        await addPvEntity(parsed.fields);
        return { section: "pv" as const, ok: true as const };
      }

      // Read before writing, because the release below needs the record as it
      // *was*: an array whose rating has just been cleared no longer carries
      // the number its limit was a percentage of.
      const previous = (await listPvEntities()).find(
        (entity) => entity.id === recordId,
      );
      await updatePvEntity(recordId, parsed.fields);

      // An array that has just left the plan must be let go of, or the last
      // limit published for it stands for ever — nothing decides for it any
      // more, so nothing would ever supersede it.
      if (
        previous &&
        (!isCurtailable(parsed.fields) ||
          pvSlug(previous) !==
            pvSlug({ id: recordId, title: parsed.fields.title }))
      ) {
        await releasePvArray(previous);
      }
      return { section: "pv" as const, ok: true as const };
    }

    case "pv-remove": {
      const id = String(formData.get("id"));
      // Same reason, and more urgent: a removed array is one nothing will ever
      // decide for again. Captured before the removal, since afterwards there
      // is nothing left to name it by.
      const removed = (await listPvEntities()).find(
        (entity) => entity.id === id,
      );
      await removePvEntity(id);
      if (removed) await releasePvArray(removed);
      return { section: "pv" as const, ok: true as const };
    }

    case "grid-save": {
      const parsed = parseGrid(formData);
      if (!parsed.ok) {
        return failed({
          section: "grid",
          recordId: null,
          errors: parsed.errors,
        });
      }
      await saveGrid(parsed.grid);
      return { section: "grid" as const, ok: true as const };
    }

    case "battery-add":
    case "battery-update": {
      const recordId = intent === "battery-update" ? editedId(formData) : null;
      const parsed = parseBattery(formData);
      if (!parsed.ok) {
        return failed({ section: "battery", recordId, errors: parsed.errors });
      }

      if (recordId) await updateBattery(recordId, parsed.fields);
      else await addBattery(parsed.fields);
      return { section: "battery" as const, ok: true as const };
    }

    case "battery-remove": {
      await removeBattery(String(formData.get("id")));
      return { section: "battery" as const, ok: true as const };
    }

    case "curtailment-save": {
      const parsed = parseCurtailmentConfig(formData);
      if (!parsed.ok) {
        return failed({
          section: "curtailment",
          recordId: null,
          errors: parsed.errors,
        });
      }

      // The form disables the checkbox in these states, but the checks have to
      // be here too: an array can stop being curtailable, or a price source can
      // be cleared, after curtailment was switched on — and nothing stops a
      // form being posted directly.
      if (parsed.config.enabled) {
        const [pvEntities, prices, grid, previous] = await Promise.all([
          listPvEntities(),
          readPriceConfig(),
          readGrid(),
          readCurtailmentConfig(),
        ]);
        const [error] = missingPvSetup(
          { pvEntities, prices, grid },
          !previous.enabled,
        );
        if (error) {
          return failed({
            section: "curtailment",
            recordId: null,
            errors: { enabled: error },
          });
        }
        if (!previous.enabled) {
          await refreshPrices(prices);
          const { error: priceError } = cachedPrices(prices);
          if (priceError) {
            return failed({
              section: "curtailment",
              recordId: null,
              errors: { enabled: priceError },
            });
          }
          await confirmEvccFeedIn(prices);
        }
      }

      await saveCurtailmentConfig(parsed.config);
      return { section: "curtailment" as const, ok: true as const };
    }

    default:
      // Only our own forms post here, so an unknown intent is a bug in this
      // file, not something a user can reach by filling something in wrong.
      throw data(`Unknown settings intent: ${intent}`, { status: 400 });
  }
}

export default function Settings({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const {
    pvEntities,
    grid,
    batteries,
    curtailment,
    prices,
    marketIssue,
    feedInDetail,
  } = loaderData;
  const actionableChecks = pvDoctorChecks(
    { pvEntities, grid, prices },
    Boolean(curtailment.setupComplete),
  ).filter((check) => check.actionable);
  const page = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!actionData || !("errors" in actionData)) return;
    const invalid = page.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not(:disabled), [data-settings-error]',
    );
    if (!invalid) return;
    for (
      let group = invalid.closest("details");
      group;
      group = group.parentElement?.closest("details") ?? null
    ) {
      group.open = true;
    }
    invalid.focus();
  }, [actionData]);

  const { hash } = useLocation();
  const flashCard = useCardFlash();
  useEffect(() => {
    const target = document.getElementById(hash.slice(1));
    if (!target || !page.current?.contains(target)) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
    const card = target.querySelector<HTMLElement>("[data-card-body]");
    if (card) return flashCard(card);
  }, [flashCard, hash]);

  return (
    <main ref={page} className="page settings-page">
      <h1 style={pageTitleStyle}>Settings</h1>
      {actionableChecks.length > 0 && (
        <TitledCard title="Doctor">
          <PvDoctorChecks checks={actionableChecks} />
        </TitledCard>
      )}
      <p>
        <Link to="/settings/backup">Back up or restore settings</Link>
      </p>

      <div className="settings-layout" style={{ marginTop: "1.5rem" }}>
        <div className="settings-stack">
          <PvSection pvEntities={pvEntities} actionData={actionData} />
          <GridSection grid={grid} actionData={actionData} />
          <BatteriesSection batteries={batteries} actionData={actionData} />
          <PricesSection
            config={prices}
            marketIssue={marketIssue}
            feedInDetail={feedInDetail}
            actionData={actionData}
          />
        </div>
        <CurtailmentSection
          key={String(curtailment.enabled)}
          config={curtailment}
          requirements={missingPvSetup(
            { pvEntities, prices, grid },
            !curtailment.enabled,
          )}
          actionData={actionData}
        />
      </div>
    </main>
  );
}
