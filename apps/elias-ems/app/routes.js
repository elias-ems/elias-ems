import { index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.jsx"),
  route("diagnostics", "routes/diagnostics.jsx"),
  route("settings", "routes/settings.jsx"),
  route("api/energy-forecast", "routes/energy-forecast.js"),
  route("api/doctor", "routes/doctor.js"),
];
