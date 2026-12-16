import { exportBackup } from "../backup.js";
import { previewContext } from "../preview.server.js";

export async function loader({ context }) {
  const settings = await context.get(previewContext).snapshot();
  return new Response(exportBackup(settings), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": 'attachment; filename="superstroom-settings.json"',
      "Cache-Control": "no-store",
    },
  });
}
