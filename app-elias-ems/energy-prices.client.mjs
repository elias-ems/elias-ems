function bindPlot(chart) {
  const plot = chart.querySelector(".price-chart-plot");
  if (!plot) return () => {};
  const bars = [...plot.querySelectorAll("rect")];
  const pattern = plot.querySelector("#forecast-hatch");
  const svg = plot.querySelector("svg");
  const observer = new ResizeObserver(
    ([
      {
        contentRect: { width, height },
      },
    ]) => {
      if (!width || !height) return;
      pattern.setAttribute("width", (800 / width).toString());
      pattern.setAttribute("height", (800 / height).toString());
    },
  );
  observer.observe(svg);
  const slots = [...plot.querySelectorAll(".price-chart-slot")];
  const tooltip = plot.querySelector(".price-chart-tooltip");
  let hovered;
  let focused;
  let previous;

  function updateTooltip() {
    previous?.classList.remove("price-chart-active");
    const slot = hovered ?? focused;
    tooltip.hidden = !slot;
    if (!slot) return;
    previous = bars[slots.indexOf(slot)];
    previous.classList.add("price-chart-active");
    const middle =
      parseFloat(slot.style.left) + parseFloat(slot.style.width) / 2;
    tooltip.style.left = `clamp(4.75rem, ${middle}%, calc(100% - 4.75rem))`;
    const labels = slot.getAttribute("aria-label").split(", ");
    const status = labels.pop();
    const price = labels.pop();
    const [timeLabel, amountLabel, statusLabel] = tooltip.children;
    timeLabel.textContent = labels.join(", ");
    amountLabel.textContent = price;
    statusLabel.textContent = status;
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
const chart = card.querySelector("[data-price-chart]");
const nav = card.querySelector(".price-window");
const announcement = card.querySelector("[data-price-announcement]");
const error = card.querySelector("[data-price-error]");
let disconnectPlot = bindPlot(chart);
let changing = false;

nav.addEventListener("click", async (event) => {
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
    const nextChart = page.querySelector(".energy-prices [data-price-chart]");
    const nextArrows = page.querySelectorAll(".price-window a[data-direction]");
    if (!nextChart || nextArrows.length !== 2)
      throw new Error("Forecast unavailable.");

    disconnectPlot();
    chart.replaceChildren(...nextChart.childNodes);
    chart.dataset.windowLabel = nextChart.dataset.windowLabel;
    disconnectPlot = bindPlot(chart);
    for (const next of nextArrows) {
      const current = nav.querySelector(
        `[data-direction="${next.dataset.direction}"]`,
      );
      for (const attr of ["href", "aria-disabled", "role"]) {
        const value = next.getAttribute(attr);
        if (value === null) current.removeAttribute(attr);
        else current.setAttribute(attr, value);
      }
    }
    if (!arrow.hasAttribute("href") && document.activeElement === arrow) {
      nav.querySelector("a[href]")?.focus({ preventScroll: true });
    }
    announcement.textContent = nextChart.dataset.windowLabel;
    history.replaceState(history.state, "", url);
  } catch {
    error.hidden = false;
  } finally {
    chart.removeAttribute("aria-busy");
    changing = false;
  }
});
