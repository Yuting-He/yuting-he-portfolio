# How to test HeatLens prospectively

This proposed study tests forecast skill and user understanding separately. Register the dates, sites, thresholds and exclusions before viewing test outcomes.

## Freeze what a visitor could see

The [offline capture script](freeze-forecast.md) separates eligible cutoffs from historical replays. Store the original monitor log alongside the matching release inputs.

1. Pilot collection for 14 days. Preserve each [verified four-file archive](heatlens-release.md) with its code and spatial inputs before operational retention expires. Follow the [source terms](../THIRD_PARTY_NOTICES.md).
2. At 18:00 Europe/Berlin each day D, capture the served snapshot and source clocks. Require successful verification by the cutoff, `forecast.dates[2]` equal to D and valid sources. Log missed probes, stale releases and quarantined basin-days separately. Never backfill with later runs.
3. Freeze one row per cutoff, basin `id` and target date D+1 through D+6. Save location, elevation, `days[].tmaxC`, forecast digest, snapshot ID, model version, commit, generation and verification times. Lead counts calendar days from the decision. Upstream run time is unknown.

## Test daily maximum temperature

**Reference.** Obtain a separate quality-controlled station archive. Exclude HeatLens input sites, checking aliases against `context.dwdStationId` at each cutoff. Document any unknown overlap with upstream model inputs. The displayed station comparison and maximum so far cannot supply independent outcomes.

**Matching.** Before reading temperatures, select each forecast point’s nearest eligible station within 10 km and 150 m elevation difference. Break ties by station ID. For shared stations retain the closest pair, then the lowest basin ID. These tolerances are proposed study choices. Match complete 2 m maxima in °C for the same Berlin midnight-to-midnight interval, including 23- and 25-hour days. Record rejected pairs, retrieval times, quality flags and revisions.

**Holdouts.** Reserve a contiguous basin group, its stations and shared forecast points from development. Exclude adjacent basins from fitting. Develop elsewhere for one full year after the pilot, then freeze all choices. In year two, report familiar and reserved areas separately. Split by target date, leave a six-day gap and keep multi-day events together. This split applies to HeatLens. Upstream model training geography remains outside our control.

**Comparisons.** On identical rows compare with D−1’s frozen model maximum (persistence) and a seasonal mean from development observations within 15 days of the target day of year. Report by lead, season, region and model version.

| Report | Include |
| --- | --- |
| Availability | Planned rows, usable forecasts, matched stations, missing observations, failed quality checks and paired sample size |
| Error | Mean forecast minus observation, mean absolute error in °C and paired differences from each baseline |
| Robustness | Equal-station averages alongside pooled results, event-block uncertainty intervals and a documented failure example |

Publish exclusion counts, keeping missing values missing. For dry and wet indices, first secure independent labels and freeze event definitions and cutoffs. Report hits, misses, false alarms, correct negatives and prevalence separately. The 0–100 indices are uncalibrated.

## Can readers tell when guidance stops?

Fix Munich (DE212) and the date. Rotate roles and English/German order across readers. Ask what to check first, why and where official warnings apply. Probe overnight heat for residents, root-zone conditions for farmers, planting context for gardeners and responsible authorities for municipal teams.

Use a labelled simulation clock on the same day just before and after the first required source expires. Ask which source expired and what remains usable. Check screen and export together. Expect `model.guidanceStatus` to change from `current` to `paused`, `guidance.actionIds` to empty and the official warning link to remain accessible. Test historical and unavailable views separately.

Record anonymous task codes, first clicks, elapsed times and misreadings. Report denominators by language and role. Retest revised wording with new readers before claiming a benefit.
