export function bindPlot(chart) {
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
    const x =
      (pointer?.clientX ?? anchor.left + anchor.width / 2) - bounds.left;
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

  const controller = new AbortController();
  const options = { signal: controller.signal };
  for (const [index, slot] of slots.entries()) {
    const followPointer = (event) => {
      hovered = slot;
      updateTooltip(event);
    };
    slot.addEventListener("pointerenter", followPointer, options);
    slot.addEventListener("pointermove", followPointer, options);
    slot.addEventListener(
      "pointerleave",
      () => {
        hovered = undefined;
        updateTooltip();
        if (focused === slot) positionTooltip(slot);
      },
      options,
    );
    slot.addEventListener("click", () => slot.focus(), options);
    slot.addEventListener(
      "focus",
      () => {
        for (const item of slots) item.tabIndex = item === slot ? 0 : -1;
        focused = slot;
        updateTooltip();
      },
      options,
    );
    slot.addEventListener(
      "blur",
      () => {
        focused = undefined;
        updateTooltip();
      },
      options,
    );
    slot.addEventListener(
      "keydown",
      (event) => {
        const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!direction) return;
        event.preventDefault();
        hovered = undefined;
        slots[index + direction]?.focus();
      },
      options,
    );
  }
  return () => {
    observer.disconnect();
    controller.abort();
  };
}
