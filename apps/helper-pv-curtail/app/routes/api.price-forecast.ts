import { readHomePriceForecast } from "../lib/price-source.server";

export function loader({ request }: { request: Request }) {
  const selectedDay = new URL(request.url).searchParams.get("forecast");
  return readHomePriceForecast(Date.now(), selectedDay);
}
