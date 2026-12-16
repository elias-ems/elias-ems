import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import { appConfig } from "../../libs/app-runtime/vite-config.mjs";

export default defineConfig({ ...appConfig, plugins: [reactRouter()] });
