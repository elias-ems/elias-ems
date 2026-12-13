export const dayMs = 24 * 60 * 60 * 1000;

/** @param {string | null | undefined} zone */
export function calendarFor(zone) {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" };
  try {
    return new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: zone ?? "UTC",
    });
  } catch {
    return new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" });
  }
}

/**
 * @param {number} day
 * @param {string} timeZone
 */
export function midnight(day, timeZone) {
  const offsets = new Intl.DateTimeFormat("en", {
    timeZone,
    timeZoneName: "longOffset",
  });
  const offset = (at) => {
    const zone = offsets
      .formatToParts(at)
      .find(({ type }) => type === "timeZoneName").value;
    const match = zone.match(/^GMT([+-])(\d\d):(\d\d)$/);
    return match
      ? (match[1] === "-" ? -1 : 1) *
          (Number(match[2]) * 60 + Number(match[3])) *
          60_000
      : 0;
  };
  const before = offset(day - dayMs);
  const first = day - before;
  if (offset(first) === before) return first;

  const after = offset(day + dayMs);
  const second = day - after;
  if (offset(second) === after) return second;

  // Skipped midnight starts at the offset change between the two candidates.
  let low = second;
  let high = first;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (offset(middle) === before) low = middle;
    else high = middle;
  }
  return high;
}

/** @param {number} date */
export function dayKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * @param {number} date
 * @param {number} today
 * @param {number} last
 */
export function dayNavigation(date, today, last) {
  const href = (target) => target <= today ? "./" : `?forecast=${dayKey(target)}`;
  return {
    previous: date > today ? href(date - dayMs) : null,
    next: date < Math.max(today, last) ? href(date + dayMs) : null,
  };
}

/**
 * @param {number} day
 * @param {number} lastDay
 * @param {string} timeZone
 * @param {string | null} [selectedDay]
 */
export function forecastWindow(day, lastDay, timeZone, selectedDay) {
  const lastWindow = Math.max(day, lastDay - dayMs);
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(selectedDay ?? "")
    ? Date.parse(`${selectedDay}T00:00:00Z`)
    : NaN;
  const lastMobileDay = Math.max(lastDay, day + dayMs);
  const mobileDay =
    requested >= day && requested <= lastMobileDay ? requested : day;
  const windowDay = Math.min(mobileDay, lastWindow);
  const start = midnight(windowDay, timeZone);
  const tomorrow = midnight(windowDay + dayMs, timeZone);
  const end = midnight(windowDay + 2 * dayMs, timeZone);

  return {
    start,
    today: day,
    lastDay,
    timeZone,
    tomorrow,
    end,
    date: windowDay,
    mobile: {
      start: midnight(mobileDay, timeZone),
      end: midnight(mobileDay + dayMs, timeZone),
      date: mobileDay,
      ...dayNavigation(mobileDay, day, lastDay),
    },
    ...dayNavigation(windowDay, day, lastWindow),
  };
}
