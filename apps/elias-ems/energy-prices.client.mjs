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

  function updateTooltip() {
    previous?.classList.remove("price-chart-active");
    const slot = hovered ?? focused;
    tooltip.hidden = !slot;
    if (!slot) return;
    previous = slot;
    previous.classList.add("price-chart-active");
    const middle =
      parseFloat(slot.style.left) + parseFloat(slot.style.width) / 2;
    tooltip.style.left = `clamp(min(6rem, 50%), ${middle}%, max(calc(100% - 6rem), 50%))`;
    const [timeLabel, amountLabel, statusLabel, energyLabel] = tooltip.children;
    timeLabel.textContent = slot.dataset.time;
    amountLabel.textContent = slot.dataset.value ?? "";
    statusLabel.textContent = slot.dataset.detail;
    energyLabel.textContent = slot.getAttribute("aria-description") ?? "";
  }

  for (const [index, slot] of slots.entries()) {
    slot.addEventListener("pointerenter", () => {
      hovered = slot;
      updateTooltip();
    });
    slot.addEventListener("pointerleave", () => {
      hovered = undefined;
      updateTooltip();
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
