import { useLayoutEffect, useState } from "react";
import { dayMs, midnight } from "../energy-prices/forecast-window.mjs";
import { localDay } from "./chartDates";

export function useChartCalendar(serverDay: number, timeZone: string) {
  const [calendar, setCalendar] = useState({
    today: serverDay,
    locale: "en-GB",
  });
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      const now = Date.now();
      const today = localDay(now, timeZone);
      setCalendar({ today, locale: navigator.language });
      timer = setTimeout(update, midnight(today + dayMs, timeZone) - now);
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [timeZone, serverDay]);
  return calendar;
}
