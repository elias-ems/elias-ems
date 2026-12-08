import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [reactRouter()],
  resolve: {
    dedupe: ["react", "react-dom", "react-router"],
  },
  server: {
    fs: {
      allow: [".", "../helper-pv-curtail/app/shared"],
    },
  },
  experimental: {
    renderBuiltUrl(_filename, { hostType }) {
      // CSS assets must resolve under the current Supervisor ingress prefix.
      if (hostType === "css") return { relative: true };
    },
  },
});
