function bindPlot(chart) {
  const plot = chart.querySelector(".price-chart-plot");
  if (!plot) return () => {};
  const svg = plot.querySelector("svg");
  const hatch = svg.querySelector("pattern");
  const observer = new ResizeObserver(
    ([
      {
        contentRect: { width, height },
      },
    ]) => {
      if (!width || !height) return;
      hatch.setAttribute("width", (800 / width).toString());
      hatch.setAttribute("height", (800 / height).toString());
      const active = hovered ?? focused;
      if (active) positionTooltip(active);
    },
  );
  observer.observe(svg);
  const slots = [
    ...plot.querySelectorAll(".price-chart-slot, .energy-chart-hit"),
  ];
  const tooltip = plot.querySelector(".price-chart-tooltip");
  let hovered;
  let focused;
  let previous;

  function positionTooltip(slot, pointer) {
    const bounds = plot.getBoundingClientRect();
    const anchor = slot.getBoundingClientRect();
    const x = (pointer?.clientX ?? anchor.left + anchor.width / 2) - bounds.left;
    const y = (pointer?.clientY ?? anchor.top + anchor.height / 2) - bounds.top;
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const gap = 10;
    const left = x + gap + width <= bounds.width ? x + gap : x - gap - width;
    const top = y - gap >= height ? y - gap - height : y + gap;
    tooltip.style.left = `${Math.max(0, Math.min(left, bounds.width - width))}px`;
    tooltip.style.top = `${Math.max(0, Math.min(top, bounds.height - height))}px`;
  }

  function updateTooltip(pointer) {
    const slot = hovered ?? focused;
    if (slot === previous) {
      if (slot && pointer) positionTooltip(slot, pointer);
      return;
    }
    previous?.classList.remove("price-chart-active");
    previous = slot;
    tooltip.hidden = !slot;
    if (!slot) return;
    slot.classList.add("price-chart-active");
    const [timeLabel, amountLabel, statusLabel, energyLabel] = tooltip.children;
    timeLabel.textContent = slot.dataset.time;
    amountLabel.textContent = slot.dataset.value ?? "";
    statusLabel.textContent = slot.dataset.detail;
    energyLabel.textContent = slot.getAttribute("aria-description") ?? "";
    positionTooltip(slot, pointer);
  }

  for (const [index, slot] of slots.entries()) {
    const followPointer = (event) => {
      hovered = slot;
      updateTooltip(event);
    };
    slot.addEventListener("pointerenter", followPointer);
    slot.addEventListener("pointermove", followPointer);
    slot.addEventListener("pointerleave", () => {
      hovered = undefined;
      updateTooltip();
      if (focused === slot) positionTooltip(slot);
    });
    slot.addEventListener("click", () => slot.focus());
    slot.addEventListener("focus", () => {
      for (const item of slots) item.tabIndex = item === slot ? 0 : -1;
      focused = slot;
      updateTooltip();
    });
    slot.addEventListener("blur", () => {
      focused = undefined;
      updateTooltip();
    });
    slot.addEventListener("keydown", (event) => {
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      hovered = undefined;
      slots[index + direction]?.focus();
    });
  }
  return () => observer.disconnect();
}

const card = document.querySelector(".energy-prices");
const chart = card.querySelector("[data-price-views]");
const announcement = card.querySelector("[data-price-announcement]");
const error = card.querySelector("[data-price-error]");
function bindViews() {
  const cleanups = Array.from(
    chart.querySelectorAll("[data-price-view]"),
    bindPlot,
  );
  return () => cleanups.forEach((cleanup) => cleanup());
}

let cleanupPlot = bindViews();
let changing = false;

chart.addEventListener("click", async (event) => {
  const arrow = event.target.closest("a[data-direction]");
  if (
    !arrow?.hasAttribute("href") ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  if (changing) return;
  changing = true;
  error.hidden = true;
  chart.setAttribute("aria-busy", "true");
  try {
    const url = new URL(arrow.href);
    const response = await fetch(url);
    if (!response.ok) throw new Error("Forecast request failed.");
    const page = new DOMParser().parseFromString(
      await response.text(),
      "text/html",
    );
    const nextChart = page.querySelector(".energy-prices [data-price-views]");
    const view = arrow.closest("[data-price-view]").dataset.priceView;
    const nextView = nextChart?.querySelector(`[data-price-view="${view}"]`);
    if (!nextView) throw new Error("Forecast unavailable.");

    const restoreFocus = document.activeElement === arrow;
    cleanupPlot();
    chart.replaceChildren(...nextChart.childNodes);
    cleanupPlot = bindViews();
    const activeView = chart.querySelector(`[data-price-view="${view}"]`);
    if (restoreFocus) {
      const nav = activeView.querySelector(".price-window");
      const nextArrow =
        nav.querySelector(
          `[data-direction="${arrow.dataset.direction}"][href]`,
        ) ?? nav.querySelector("a[href]");
      nextArrow?.focus({ preventScroll: true });
    }
    announcement.textContent = activeView.dataset.windowLabel;
    history.replaceState(history.state, "", url);
  } catch {
    error.hidden = false;
  } finally {
    chart.removeAttribute("aria-busy");
    changing = false;
  }
});
