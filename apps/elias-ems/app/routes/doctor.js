import { previewContext } from "../preview.server.js";

export async function loader({ context }) {
  return Response.json(await context.get(previewContext).getDoctorReport(), {
    headers: { "Cache-Control": "no-cache" },
  });
}
