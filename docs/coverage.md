# How much of a district does the soil estimate represent?

A farmer checking Stade on 31 December 2026 would have seen 100% soil coverage under the earlier calculation. The valid soil estimates covered 952.0695 km² out of a district area of 1,205.4180 km². Using the full area gives **78.983%**. The DWD soil estimate therefore drops out of the score. The wet-stress index changes from 22 to 11, while the district remains eligible for a regional assessment.

[All 400 districts](coverage-2026-12-31.csv) · [Frozen model inputs](coverage-input-2026-12-31.json) · [Calculation](../scripts/coverage-report.mjs)

## Scope and method

This comparison uses snapshot `20261231062059-183e32777169`, generated on 31 December 2026 at 06:20:59 UTC. The decision date is the same day in Berlin. The farmer view uses local dominant land use, automatic growth stage, a 90 cm soil profile and local soil. DWD and UFZ soil baselines are dated 29 December 2026. Scores are screening indices on a 0–100 scale. The comparison isolates a calculation change. It cannot establish forecast accuracy.

The 0.8.0 baseline divided valid soil area by mapped area and compared a rounded coverage percentage with 85%. The full-area rule introduced in 0.8.1 and audited for 0.9.0 divides valid soil area by the entire district area and applies the threshold before display rounding. On this date, rounding alone changed no baseline decision. Every basin passed the soil-moisture range check on this date. The two suspect readings in the archived forecast were on later dates.

The denominator for a state includes each district exactly once, even when every overlapping basin in a district is excluded. A basin uses its own area. For a regional score, usable spatial coverage must reach 50% and area-weighted input completeness must reach 85%. The nFK threshold applies separately to the selected crop profile and depth. Missing soil values do not contribute to the mean. Where nFK is excluded, dry and wet indices use the remaining components. The score can rise or fall because the omitted component can lie above or below the other signals.

## Which results changed?

Of 400 districts, **398 retained a regional score**. In 365 the soil component was included. Another 18 already had insufficient soil coverage and four had no valid value for this profile. Eleven additional districts excluded the soil component under the full-area rule. Nine of those eleven changed their rounded overall impact score.

| District | Earlier coverage | Full-area coverage | Dry stress | Wet stress | Farmer impact |
| --- | ---: | ---: | ---: | ---: | ---: |
| Berchtesgadener Land | 100% | 73.717% | 9 → 11 | 21 → 14 | 16 → 15 |
| Passau, Landkreis | 100% | 82.987% | 10 → 12 | 10 → 9 | 13 → 13 |
| Vorpommern-Rügen | 100% | 69.860% | 7 → 8 | 23 → 14 | 16 → 13 |
| Stade | 100% | 78.983% | 6 → 7 | 22 → 11 | 15 → 12 |
| Aurich | 100% | 52.308% | 5 → 6 | 6 → 6 | 10 → 11 |
| Wesermarsch | 100% | 75.180% | 3 → 4 | 19 → 22 | 13 → 14 |
| Saarpfalz-Kreis | 87% | 81.335% | 7 → 8 | 13 → 11 | 13 → 13 |
| Vogtlandkreis | 100% | 84.578% | 4 → 5 | 7 → 8 | 10 → 11 |
| Nordfriesland | 100% | 82.252% | 11 → 13 | 12 → 2 | 14 → 12 |
| Ostholstein | 100% | 68.970% | 7 → 8 | 11 → 13 | 12 → 13 |
| Plön | 100% | 77.767% | 2 → 3 | 14 → 15 | 11 → 12 |

Vogtlandkreis falls below the threshold even though rounding to a whole percentage would show 85%. Emden (DE942, 44.470%) and Wilhelmshaven (DE945, 40.995%) both lack sufficient spatial coverage for any score. Their blank CSV scores indicate unavailable results. The four districts without the selected soil profile are Freiburg im Breisgau, Cottbus, Frankfurt (Oder) and Oder-Spree.

## Reproduce the comparison offline

From the repository root, run `node scripts/coverage-report.mjs` to recalculate and compare all rows. Run `node --test tests/coverage.test.mjs` for threshold, overlap, missing-input and station-pairing checks. Both commands leave the live dataset unchanged. An optional `--source path/to/forecast.json.gz` checks the reduced inputs against the original archive after verifying the uncompressed forecast digest. Use `--write` only when intentionally regenerating the checked-in table.

The reduced input contains one record per source basin and only the fields needed for these scores. The administrative crosswalk assigns 604 of 614 basins. The CSV gives areas in km², percentage columns in percentage points, and scores before and after the coverage change. Its reason column distinguishes a failed spatial gate, a missing profile, existing insufficient coverage, newly excluded profiles and included profiles. Area rounding in the source crosswalk can create tiny excesses. The model checks these against the precision of the recorded areas and caps displayed coverage at 100%.

Source data include Open-Meteo DWD ICON, DWD AMBAV, UFZ-Dürremonitor / Helmholtz-Zentrum für Umweltforschung, HydroBASINS and Eurostat GISCO. Processing includes day selection, centroid sampling, depth averaging, overlap weighting and scoring. [Data credits and usage terms](../THIRD_PARTY_NOTICES.md) apply to the extracts and their sources.
