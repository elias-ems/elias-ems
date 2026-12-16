import { spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (typeof Temporal === "undefined") {
  throw new Error("Forecast oracles require Temporal. Use the Node version pinned in mise.toml.");
}

const repository = fileURLToPath(new URL("../../..", import.meta.url));
const dependencies = join(repository, "apps/superstroom/node_modules");
// Both the app and the shared calendar must be inside the gap check's package.
const scratch = await mkdtemp(join(tmpdir(), "superstroom-oracles-"));
try {
  for (const file of [
    "apps/superstroom/energy-prices.mjs",
    "apps/superstroom/vitest.oracle.config.mjs",
  ]) {
    const target = join(scratch, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(repository, file), target);
  }
  await cp(join(repository, "apps/superstroom/test"), join(scratch, "apps/superstroom/test"), { recursive: true });
  await cp(join(repository, "libs/energy-prices"), join(scratch, "libs/energy-prices"), { recursive: true });
  await symlink(dependencies, join(scratch, "node_modules"), "junction");
  await writeFile(join(scratch, "package.json"), '{"name":"superstroom-oracles","private":true,"type":"module"}\n');

  const result = spawnSync(process.execPath, [
    join(dependencies, ".bin/oracle-gaps"),
    "--package", ".",
    "--config", "apps/superstroom/vitest.oracle.config.mjs",
    "--source", "libs/energy-prices/forecast-window.mjs,apps/superstroom/energy-prices.mjs",
    "--seed", "20260906",
    ...process.argv.slice(2),
  ], { cwd: scratch, stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
