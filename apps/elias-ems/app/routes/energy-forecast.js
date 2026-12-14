import { previewContext } from "../preview.server.js";

export async function loader({ request, context }) {
  const { prices } = await context.get(previewContext).load(request, "/");
  const { forecast, energy } = await prices;
  return Response.json({ ...forecast, energy: await energy }, {
    headers: { "Cache-Control": "no-cache" },
  });
}
