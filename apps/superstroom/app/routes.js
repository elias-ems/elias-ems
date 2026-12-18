import { index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.jsx"),
  route("health", "routes/health.jsx"),
  route("settings", "routes/settings.jsx"),
  route("api/energy-forecast", "routes/energy-forecast.js"),
  route("api/home", "routes/home-data.js"),
  route("api/settings-backup.json", "routes/backup.js"),
  route("api/connection", "routes/connection.js"),
  route("api/doctor", "routes/doctor.js"),
];
