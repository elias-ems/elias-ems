import { useState } from "react";
import { Form, useNavigation } from "react-router";
import type { readPowerSensors } from "../../lib/doctor.server";
import { formatWatts } from "../../lib/formatters";
import { useFetchedJson } from "../../lib/json-fetch";
import { formStyle, hintStyle, inputStyle } from "../form";

export default function PowerSensorPicker({
  target,
  title,
  current,
  assigned,
}: {
  target: string;
  title: string;
  current: string;
  assigned: string[];
}) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const navigation = useNavigation();
  const { data, failing } = useFetchedJson<
    Awaited<ReturnType<typeof readPowerSensors>>
  >("/api/power-sensors", { enabled: open });
  const sensors = data?.sensors.filter(
    (sensor) =>
      sensor.entityId !== current && !assigned.includes(sensor.entityId),
  );
  const selected = sensors?.find((sensor) => sensor.entityId === selectedId);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{`Find a power sensor for ${title}`}</summary>
      {failing ? (
        <p role="status">Sensor discovery is unavailable. Reopen to retry.</p>
      ) : !sensors ? (
        <p role="status">Looking for power sensors…</p>
      ) : sensors.length === 0 ? (
        <p role="status">
          No other available sensors reporting power in watts.
        </p>
      ) : (
        <Form method="post" style={formStyle}>
          <input type="hidden" name="intent" value="apply-power-sensor" />
          <input type="hidden" name="target" value={target} />
          <input type="hidden" name="previous" value={current} />
          <label>
            Power sensor for {title}
            <select
              name="entityId"
              style={{ ...inputStyle(), display: "block", maxWidth: "100%" }}
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              <option value="">Choose a sensor</option>
              {sensors.map((sensor) => (
                <option key={sensor.entityId} value={sensor.entityId}>
                  {sensor.name} ({sensor.entityId})
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <p style={hintStyle} role="status">
              Reading at discovery: {formatWatts(selected.watts)}.{" "}
              {target === "grid"
                ? "Confirm this is net grid power: positive when importing, negative when exporting."
                : "Confirm this is the array’s generation: positive when producing."}
            </p>
          )}
          <div>
            <button
              type="submit"
              disabled={!selected || navigation.state !== "idle"}
            >
              Apply sensor
            </button>
          </div>
        </Form>
      )}
    </details>
  );
}
