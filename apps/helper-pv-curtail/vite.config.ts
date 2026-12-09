import { fileURLToPath } from "node:url";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [reactRouter()],
  resolve: {
    alias: { "@ui": fileURLToPath(new URL("../../libs/ui", import.meta.url)) },
    dedupe: ["react", "react-dom", "react-router"],
  },
  server: {
    fs: {
      allow: [".", "../../libs/ui", "../../libs/energy-prices"],
    },
  },
  experimental: {
    renderBuiltUrl(_filename, { hostType }) {
      // CSS assets must resolve under the current Supervisor ingress prefix.
      if (hostType === "css") return { relative: true };
    },
  },
});
