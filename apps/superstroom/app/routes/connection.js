import { previewContext } from "../preview.server.js";

export function loader({ context }) {
  return Response.json(context.get(previewContext).cloudStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
