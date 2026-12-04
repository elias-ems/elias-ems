const windowSelector = document.querySelector("#price-window");
windowSelector?.addEventListener("change", () =>
  windowSelector.form.requestSubmit(),
);

const plot = document.querySelector(".price-chart-plot");
if (plot) {
  const bars = [...plot.querySelectorAll("rect")];
  const pattern = plot.querySelector("#forecast-hatch");
  const svg = plot.querySelector("svg");
  new ResizeObserver(
    ([
      {
        contentRect: { width, height },
      },
    ]) => {
      if (!width || !height) return;
      pattern.setAttribute("width", (800 / width).toString());
      pattern.setAttribute("height", (800 / height).toString());
    },
  ).observe(svg);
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
}
