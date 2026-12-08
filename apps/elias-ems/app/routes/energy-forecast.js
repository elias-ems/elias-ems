import { previewContext } from "../preview.server.js";

export async function loader({ request, context }) {
  const { forecast } = await context.get(previewContext).load(request, "/");
  return Response.json(forecast ?? null, {
    headers: { "Cache-Control": "no-cache" },
  });
}
