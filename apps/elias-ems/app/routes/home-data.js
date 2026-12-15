import { previewContext } from "../preview.server.js";

export async function loader({ request, context }) {
  const { doctorReport, setupComplete, prices } = await context
    .get(previewContext)
    .load(request, "/");
  const { forecast, energy } = await prices;
  const { trend, ...chart } = forecast;
  return Response.json(
    {
      health: { doctorReport, setupComplete },
      trend,
      forecast: { ...chart, energy: await energy },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
