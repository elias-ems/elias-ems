import { readHomePriceForecast } from "../lib/price-source.server";

export function loader({ request }: { request: Request }) {
  const params = new URL(request.url).searchParams;
  return readHomePriceForecast(
    Date.now(),
    params.get("forecast"),
    params.get("prices"),
  );
}
