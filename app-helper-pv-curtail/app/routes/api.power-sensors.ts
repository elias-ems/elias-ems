import { data } from "react-router";
import { readPowerSensors } from "../lib/doctor.server";

export async function loader() {
  try {
    return await readPowerSensors();
  } catch {
    return data({ sensors: [] }, { status: 503 });
  }
}
