import { withSettingsLock } from "../lib/control-loop.server";
import { appendDiagnostic } from "../lib/diagnostics.server";
import { apiResponse } from "../lib/settings-api.server";
import {
  BACKUP_MAX_BYTES,
  parseSettingsBackup,
  previewRevision,
  readSettings,
  restoreSettings,
  SettingsBackupError,
} from "../lib/settings-backup.server";

export function loader() {
  return apiResponse({ error: "Use POST." }, 405, "POST");
}

export async function action({ request }: { request: Request }) {
  if (request.method !== "POST") return loader();
  const contentType = request.headers.get("content-type")?.split(";", 1)[0];
  if (contentType !== "application/json") {
    return apiResponse({ error: "Use application/json." }, 415);
  }

  let bytes = 0;
  const stream = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > BACKUP_MAX_BYTES + 1024) {
          throw new SettingsBackupError(
            "Choose a backup smaller than 256 KiB.",
          );
        }
        controller.enqueue(chunk);
      },
    }),
  );

  try {
    const body: unknown = await new Response(stream)
      .json()
      .catch((error: unknown) => {
        if (error instanceof SettingsBackupError) throw error;
        return null;
      });
    if (!body || typeof body !== "object" || !("backup" in body)) {
      return apiResponse({ error: "Send a JSON settings backup." }, 400);
    }
    const incoming = parseSettingsBackup(JSON.stringify(body.backup));
    if ("intent" in body && body.intent === "preview") {
      return withSettingsLock(async () => {
        const current = await readSettings();
        return apiResponse({
          current,
          incoming,
          revision: previewRevision(current, incoming),
        });
      });
    }
    if (
      !("intent" in body) ||
      body.intent !== "apply" ||
      !("revision" in body) ||
      typeof body.revision !== "string"
    ) {
      return apiResponse(
        { error: "Preview the backup before applying it." },
        400,
      );
    }

    return apiResponse(await restoreSettings(incoming, body.revision));
  } catch (error) {
    if (error instanceof SettingsBackupError) {
      return apiResponse({ error: error.message }, 400);
    }
    appendDiagnostic(
      "pv-curtailment",
      "error",
      `Settings restore failed: ${error}`,
    );
    return apiResponse(
      { error: "Settings restore failed. Check Diagnostics." },
      500,
    );
  }
}
