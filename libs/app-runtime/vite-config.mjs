import { fileURLToPath } from "node:url";

export const appConfig = {
  resolve: {
    alias: { "@ui": fileURLToPath(new URL("../ui", import.meta.url)) },
    dedupe: [
      "react",
      "react-dom",
      "react-router",
      "@react-router/node",
      "isbot",
    ],
  },
  server: {
    fs: {
      allow: [
        ".",
        "../../libs/ui",
        "../../libs/energy-prices",
        "../../libs/app-runtime",
        "../../libs/home-assistant",
      ],
    },
  },
  experimental: {
    renderBuiltUrl(_filename, { hostType }) {
      // CSS assets must resolve under the current Supervisor ingress prefix.
      if (hostType === "css") return { relative: true };
    },
  },
};
