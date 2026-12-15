import {
  NO_CURTAILABLE_ARRAY_ERROR,
  NO_GRID_ERROR,
  NO_PRICES_ERROR,
} from "./curtailment";
import { type Grid, isGridConfigured } from "./grid";
import { isPriceConfigured, type PriceConfig } from "./prices";
import {
  isCurtailable,
  type PvEntity,
  pvLimitEventType,
  pvSlug,
} from "./pv-entities";

type PvSetup = {
  grid: Grid;
  prices: PriceConfig;
  pvEntities: PvEntity[];
};

function pvSetupChecks({ grid, prices, pvEntities }: PvSetup) {
  const arrays = pvEntities.filter(isCurtailable);
  const gridReady = isGridConfigured(grid);
  const arraysReady = arrays.length > 0;
  const pricesReady = isPriceConfigured(prices);
  const limitsReady = arrays.every(
    (array) =>
      array.controlMode !== "stepped" || array.stepLimitPercent !== null,
  );
  return [
    {
      title: "Configure grid power",
      section: "grid-settings",
      complete: gridReady,
      actionable: !gridReady,
      detail: NO_GRID_ERROR,
    },
    {
      title: "Configure a curtailable PV array",
      section: "pv-settings",
      complete: arraysReady,
      actionable: !arraysReady,
      detail: NO_CURTAILABLE_ARRAY_ERROR,
    },
    {
      title: "Configure energy prices",
      section: "price-settings",
      complete: pricesReady,
      actionable: !pricesReady,
      detail: NO_PRICES_ERROR,
    },
    {
      title: "Confirm inverter limits",
      section: "pv-settings",
      complete: arraysReady && limitsReady,
      actionable: arraysReady && !limitsReady,
      detail: "Set a fixed limit for each stepped inverter.",
    },
  ] as const;
}

export function missingPvSetup(settings: PvSetup, checkStepLimit = true) {
  const checks = pvSetupChecks(settings);
  const required = checkStepLimit ? checks : checks.slice(0, -1);
  return required
    .filter((check) => check.actionable)
    .map((check) => check.detail);
}

export function pvDoctorChecks(settings: PvSetup, setupComplete: boolean) {
  const checks = pvSetupChecks(settings);
  return [
    ...checks,
    {
      title: setupComplete ? "Initial activation" : "Enable PV curtailment",
      section: "curtailment-settings",
      complete: setupComplete,
      actionable: !setupComplete && checks.every((check) => check.complete),
      detail:
        "Enable PV curtailment after setting up your Home Assistant automations.",
    } as const,
  ];
}

export function pvAutomationYaml(array: PvEntity) {
  const eventType = pvLimitEventType(pvSlug(array));
  return `alias: ${JSON.stringify(`${array.title} PV curtailment`)}
triggers:
  - trigger: event
    event_type: ${eventType}
actions:
  - if:
      - condition: template
        value_template: "{{ trigger.event.data.released }}"
    then:
      - action: number.set_value
        target:
          entity_id: number.replace_with_inverter_limit
        data:
          value: 100
    else:
      - action: number.set_value
        target:
          entity_id: number.replace_with_inverter_limit
        data:
          value: "{{ trigger.event.data.limit_percent }}"
`;
}
