# HeatLens release and recovery

The portfolio, HeatLens and GridScout share one Pages artifact. A homepage edit therefore passes the same data checks as a HeatLens code change.

## Test a checkout without contacting providers

Use Node.js 20 or later and install dependencies with `npm ci`. The workflow uses Node 22. Install Chromium with `npx playwright install --only-shell chromium` if needed.

```sh
npm test
node scripts/validate-candidate.mjs
node scripts/check-live-freshness.mjs --saved
npm run build-assets
npm run test:browser
node scripts/assemble-site.mjs
npm run verify:portfolio
```

The last check exercises the assembled Pages subpath with external requests blocked. It follows all four homepage paths, confirms both projects and the research anchor, and compares the downloaded CV with the assembled PDF. It checks contact URLs locally.

The sample retains its actual timestamps. A saved-data pass means the snapshot was valid when collected. The UI can still show historical interpretation or pause current guidance. The test runner starts a local server on port 4191 and closes it at teardown. Use `npm run serve` on port 4173 for a separate preview.

On startup, `npm run serve` checks the existing overview and all 16 states with the browser's data loader. A working preview stays in place. If the model changed or a file is missing or damaged, the server rebuilds from `assets/live/forecast.json` offline. It leaves the original weather file unchanged.

If an incompatible preview is newer than the available forecast or its date cannot be established, the server preserves the original manifest and snapshots. It serves a separate build in `.cache/heatlens-preview` and prints the dates in the terminal. Restore the matching full forecast to preview the newer release. Browser tests read files directly, so use a separate checkout with a matching forecast and run `npm run build-assets` there before testing. An explicit build replaces the manifest.

To replay a model upgrade, point `HEATLENS_MIGRATION_ARCHIVE` at a verified four-file release archive from a previous model and run `node --test tests/model-migration.test.mjs`. With no archive selected, the test uses the repository sample and simulated prior release metadata. Both paths run offline in a temporary directory.

For a new acquisition use `npm run refresh-data` in an isolated checkout. It consumes provider quota. Run the same candidate check and omit `--saved` on the clock check. Rebuild the assets after changing inputs. Never combine a forecast, manifest or state files from different builds.

## Release path

1. The caller serializes production attempts. A PR checks the repository sample offline. A main push reuses published data. Scheduled and manual runs collect new data. All production paths first look for a successful main Pages archive.
2. Live collection may wait up to five minutes for Berlin midnight before starting its separate 12-minute acquisition budget. The workflow also has a 13-minute hard cap on that step. Transient errors during response reads share per-host retry and rate-limit budgets. Forecast requests can repair an incomplete point without downloading unrelated batches again.
3. Validate the actual input, including all 614 catalogue IDs, 5,526 basin-days, source provenance and weather ranges. The 0.8 m³/m³ upper limit is a project screening rule. Preserve outliers for investigation. A rejected candidate must never overwrite the prior input or reach production. Hourly checks run at acquisition because older saved files only contain daily summaries.
4. Assemble the site. Older verified releases may supply weather inputs. The outgoing manifest, overview and regional files must match the checkout's model version. Only referenced snapshot files are packaged. Before upload and again after any deployment wait, compare generation time with the verified archive and the newest observed public time. A code change may repackage identical inputs under a new snapshot ID. A changed input at the same time is a conflict. An unavailable or inconsistent public copy cannot establish a first baseline by itself.
5. The deployment job fetches the candidate from this run. It verifies the public result against that candidate and the checkout, including the national overview, all 16 regional files, source metadata, images and CV. It permits up to four 40-second HTTP attempts for transient errors or delayed propagation.
6. Only a successful verification creates the four-file `heatlens-release-archive`. Its forecast, manifest, build info and verification report must agree on release identity. Restoration checks the originating repository, workflow, main branch, successful run attempt, forecast digest and verified states. Avoid overwriting a restored cache with a second download in the same workspace.

## Local exclusions

The project screens daily volumetric soil moisture at 0.8 m³/m³. A value above this threshold and at most 1 is preserved in the full forecast and regional source files. HeatLens excludes that basin for that date from all scores, extremes, spatial weights and recommendations. The same basin on other dates remains eligible. The candidate report lists the values and exact district overlaps. The manifest and national overview carry the same exclusions, checked against the full forecast during release verification.

The operational limit is six distinct basins per snapshot (under 1% of the 614 basins). Seven or more stop the release for investigation. Missing, negative, nonfinite or greater-than-one values, unrelated validation errors and required source failures remain blocking. A new snapshot is assessed independently.

The denominator for spatial and crop-specific nFK coverage is the full requested area. Only usable area contributes to each numerator. Below 50% spatial coverage or 85% input completeness, the region has no score or guidance. Below 85% nFK coverage, the model omits that component. Gates use unrounded values. Exports of affected locations include `risk.metrics.quarantine`, `effectiveCoveragePct` and `targetAreaKm2`. Warnings remain separate and the usual freshness rules apply.

## If a run fails

| Signal | Evidence | Recovery |
| --- | --- | --- |
| Collection timeout or socket failure | `artifacts/refresh-status.json`, last checkpoint in the runner log | Identify the source, component, batch and stop reason. Check provider status and cooldown before another attempt. The previous Pages site stays in place. |
| Candidate blocked | `artifacts/candidate-quality.json` | Check original values, units, dates and affected district overlaps. Compare model and grid at the same issue time. Do not clip or substitute values. A later valid acquisition can clear a blocked saved-input release. |
| No trustworthy baseline | `artifacts/reuse-status.json` or `artifacts/release-guard.json` | Restore access to the verified archive or a consistent public release. The repository sample is for PRs and local use only. |
| Date changed during the live attempt | The first attempt's summary and source clocks | Only a genuine rollover can yield the recovery key. The caller runs one new attempt under the same production lock. Rebuild the full window. A second rollover or other fault fails the run. |
| Deployed but public verification failed | `artifacts/live-site-verification.json` and actual Pages build info | Identify the served commit and snapshot before deciding on a repair. The new site may already be visible. No unverified archive is promoted. Restore compatible code with the newest valid inputs, never force an older weather timestamp. |

Build and verification diagnostics are retained separately for each attempt for 14 days. The production recovery archive is retained for 30 days. A failed publication does not extend source lifetimes. If the warning feed cannot be verified, users still have the official service links.

## First production check

Check the first successful scheduled or manual deployment for the expected snapshot ID, 16 verified states and a downloadable four-file archive. On the next release, confirm the restore step references that trusted run. A local rehearsal can check data handling, but only GitHub can confirm repository permissions, environment approvals and CDN propagation.
