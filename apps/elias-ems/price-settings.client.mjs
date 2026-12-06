const form = document.querySelector(".price-settings-editor");
const sensor = form.elements.namedItem("entityId");
const save = form.querySelector('button[type="submit"]');
const status = form.querySelector('[role="status"]');

let savedValue = sensor.defaultValue;

function updateSave() {
  save.hidden = !save.disabled && sensor.value.trim() === savedValue;
}

form.addEventListener("input", () => {
  status.textContent = "";
  updateSave();
});
window.addEventListener("pageshow", updateSave);
updateSave();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const entityId = sensor.value.trim();
  if (save.disabled || entityId === savedValue) return;

  const body = new URLSearchParams(new FormData(form));
  sensor.readOnly = true;
  save.disabled = true;
  save.textContent = "Saving…";
  status.textContent = "";

  try {
    const response = await fetch(form.action, { method: "POST", body });
    if (response.ok && response.redirected) {
      savedValue = entityId;
      sensor.value = entityId;
      status.textContent = "Saved";
    } else {
      status.textContent =
        response.status === 400 || response.status === 403
          ? await response.text()
          : "Could not save settings. Try again.";
    }
  } catch {
    status.textContent = "Could not save settings. Try again.";
  } finally {
    sensor.readOnly = false;
    save.disabled = false;
    save.textContent = "Save";
    updateSave();
  }
});
