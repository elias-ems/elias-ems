import oracles from "@tanstack/eslint-plugin-oracles";

export default [
  oracles.configs.recommended,
  oracles.configs.production,
  {
    files: ["apps/ems/energy-prices.mjs", "libs/energy-prices/*.mjs"],
    plugins: { oracle: oracles },
    rules: { "oracle/probe-form": "error" },
  },
];
