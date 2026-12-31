import { runtimeSourceFreshness } from "./heatwave-state.js";

// Only the four dated observations from the archived file. Never read the rolling live map.
const snapshot = { sources: {
  radolan: { validAt: "2026-12-31T04:50:00.000Z", maximumAgeHours: 8 },
  dwdTemperature: { validAt: "2026-12-31T05:00:00.000Z", maximumAgeHours: 8 },
  ufz: { validAt: "2026-12-29T00:00:00.000Z", maximumAgeHours: 96 },
  dwdSoil: { validAt: "2026-12-29T00:00:00.000Z", maximumAgeHours: 96 }
} };

function switcher(selector, initialValue, render) {
  const group = document.querySelector(selector);
  const buttons = [...group.querySelectorAll("button")];
  const choose = active => {
    render(active);
    for (const button of buttons) button.setAttribute("aria-pressed", String(active === button));
  };
  choose(buttons[initialValue]);
  for (const button of buttons) button.addEventListener("click", () => choose(button));
  group.hidden = false;
}

switcher(".clock .switch", 2, button => {
  const time = button.dataset.time;
  const now = Date.parse("2026-12-31T" + time + ":00+01:00");
  const { sources, stale, staleSources } = runtimeSourceFreshness(snapshot, now);
  const age = Math.round(sources.radolan.ageHours * 60);
  const remaining = (Date.parse(sources.radolan.expiresAt) - now) / 60000;
  const minutes = value => String(value).padStart(2, "0");
  const box = document.querySelector(".outcome");
  box.dataset.paused = String(stale);
  box.querySelector("strong").textContent = time + (stale ? " · Guidance paused" : " · Guidance available");
  const reason = staleSources.includes("radolan")
    ? "The rain data exceeded its limit by one minute."
    : remaining === 0 ? "The radar is exactly at its limit."
      : "All four sources are within their limits.";
  box.querySelector("span").textContent = "Radar age " + Math.floor(age / 60) + " h " + minutes(age % 60) + " min. " + reason;
  for (const row of document.querySelectorAll(".clock li")) {
    row.classList.toggle("selected", row.querySelector("time").textContent === time);
  }
});

switcher(".roles", 0, button => {
  for (const figure of document.querySelectorAll(".compare figure")) {
    figure.hidden = figure.id !== button.dataset.role;
  }
});
