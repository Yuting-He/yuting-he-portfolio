// Shared by acquisition, publication, monitoring and the browser. Snapshot
// metadata describes provenance but cannot redefine these limits.
export const SOURCE_FRESHNESS_LIMIT_HOURS = Object.freeze({
  radolan: 8,
  dwdTemperature: 8,
  ufz: 96,
  dwdSoil: 96
});
export const SOURCE_POLICY_VERSION = "2026-07";

const berlinCalendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit"
});

export function berlinDate(timestamp = Date.now()) {
  return berlinCalendar.format(new Date(timestamp));
}

// Find the first instant of the next local day, including 23/25-hour days.
export function nextBerlinMidnight(now) {
  const day = berlinDate(now);
  let low = now, high = now + 26 * 3_600_000;
  while (high - low > 1) {
    const middle = Math.floor((high + low) / 2);
    if (berlinDate(middle) === day) low = middle;
    else high = middle;
  }
  return high;
}

export function requiredSourceRecords(dataset) {
  const { radolan, dwdTemperature } = dataset?.observations ?? {};
  const { ufz, dwd } = dataset?.soilMoisture ?? {};
  return {
    radolan: { status: radolan?.status, validAt: radolan?.periodEnd },
    dwdTemperature: { status: dwdTemperature?.status, validAt: dwdTemperature?.observedAt },
    ufz: { status: ufz?.status, validAt: ufz?.validAt },
    dwdSoil: { status: dwd?.status, validAt: dwd?.validAt }
  };
}

export function sourcePolicyIssues(dataset) {
  const metadata = dataset?.sourceFreshness;
  const records = requiredSourceRecords(dataset);
  const issues = [];
  if (metadata?.policyVersion !== SOURCE_POLICY_VERSION) issues.push("Unsupported source freshness policy version.");
  for (const [key, limit] of Object.entries(SOURCE_FRESHNESS_LIMIT_HOURS)) {
    const source = metadata?.sources?.[key];
    const record = records[key];
    if (source?.maximumAgeHours !== limit || record.status !== "available" ||
        typeof record.validAt !== "string" || !Number.isFinite(Date.parse(record.validAt)) ||
        record.validAt !== source?.validAt) {
      issues.push(key + " has inconsistent source freshness metadata or age limit.");
    }
  }
  return issues;
}
