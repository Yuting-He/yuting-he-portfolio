# Observe HeatLens over 14 days

The monitor is opt-in. It reads the public Pages site and writes a local observation log. It never refreshes weather data, requests map tiles, changes the Pages schedule or deploys anything. No workflow runs are added.

## Start and review

Use Node.js 20 or later from the repository root. These commands exercise the observer and print a rolling report without a network connection.

```sh
node --test tests/heatlens-monitor.test.mjs
node scripts/heatlens-monitor.mjs report
```

For one public check run `node scripts/heatlens-monitor.mjs sample`. For a baseline, run the following command on a host that can remain awake for 14 days.

```sh
node scripts/heatlens-monitor.mjs watch
```

The foreground process samples immediately, then every 15 minutes for 14 elapsed days. Stop with Ctrl+C. A restart appends to the same log and starts another 14-day timer. Alternatively, schedule `sample` every 15 minutes on one host. Use one collector per log. A failed one-off check records the failure and exits nonzero. A stale but coherent release is a successful check with paused guidance.

Each record in `artifacts/monitor/observations.jsonl` contains UTC timestamps and a fixed Berlin state (`DE3`) Residents view for the current Berlin day. The observer reads the HeatLens page, entry JS and CSS, build identity, manifest and national overview. Conditional GETs reduce repeated transfers. The signed-in account and GitHub CLI are unnecessary for sampling. This measures a functioning data path from one vantage point. A headless browser journey and verification of all 16 regional files are separate release tests.

The installed model uses the browser's data client. A separate read-only adapter also understands the previous `0.8.1-local-coverage` release. It verifies the overview digest, window, identity and exclusion list, then reads the saved state result. It never rescores old inputs or changes the browser's version check. An unsupported model records a failed check and unknown guidance. Investigate observer compatibility before interpreting such a failure as an outage.

## Interpret the report

`report` covers the preceding 336 hours. An optional end instant fixes the window for reproducible comparisons, for example `node scripts/heatlens-monitor.mjs report 2027-01-15T00:00:00Z`. Save the output in a local file if you want to compare windows. The log stays outside the Pages publication set.

| Measure | Interpretation |
| --- | --- |
| Access | Successful resource and identity checks divided by actual checks. Empty 15-minute slots appear separately. A zero denominator yields a null rate. |
| Guidance | Each successful observation covers the time until the next observation or 15 minutes, whichever comes first. The estimate splits at source expiry, the snapshot limit or Berlin midnight. Local score suppression is counted separately as unavailable. Failed probes and gaps remain unknown. Both the current and unknown fractions use the entire 20,160-minute window. |
| Source expiry | At first observation of each build, `sourceMinutesLeft` counts down to the earliest required source expiry (`sourceExpiresAt`). Negative values mean a source already expired. |
| Guidance expiry | `guidanceMinutesLeft` is the maximum remaining time until `guidanceUntil` for the same build. The first limit wins (`guidanceLimit` is `source`, `berlin-midnight` or `snapshot-age`). Paused guidance has zero minutes left. An unavailable local score has no estimate. |
| Other signals | The report counts changed-day checks and warning-feed states separately. Warnings have their own age limits. Two consecutive probe failures or a backwards data timestamp generate local alerts. |

`releases` records each build at first observation in the window. `latestProbe` gives the last in-window probe, including failures. Its remaining minutes refer to `checkedAt`. The `less-than-one-refresh-cycle` alert lists which windows have fewer than 360 minutes left at first observation in `shortWindows`. A source can still be fresh after guidance pauses at midnight. The expiry estimate assumes the build stays unchanged. Only the time supported by probes counts towards measured availability.

The fixed state can itself lose coverage. Investigate unavailable intervals using the release's exclusions. Time before the first sample is unknown, even when the latest snapshot describes earlier dates. An empty log means 100% unknown. Inspect the JSONL records for the exact release, source clocks and failure stage. The report reads earlier logs using their saved deadlines without rewriting them.

## Optional workflow audit

```sh
node scripts/heatlens-monitor.mjs audit
```

This adds the repository's main-branch Pages workflow history to the same rolling report. The optional end instant works as for `report`. GitHub CLI needs Actions read access. The audit queries run and job metadata once per report, including reruns. Only for a failed collection does it try to retrieve that attempt's diagnostic artifact in a temporary directory. It keeps only the failing host and deletes the temporary copy. Expired or missing diagnostics leave a null host. GitHub API errors abort the audit. The offline report remains available.

- **Workflow outcomes** count each attempt once, including reruns. `pipeline.workflowOutcomes` groups all attempts and each event (`schedule`, `workflow_dispatch`, `push`) by whether the observer recognised a started primary or recovery build. `comparable` covers such builds. `unclassified` includes the old standalone build layout, unknown layouts and attempts without a started build. Each group counts success, failure (including timeouts and startup failures), cancellation and incomplete or other conclusions. The separate `pipeline.unclassified` ID list includes only concluded attempts.
- **Acquisition** counts eligible candidates per started collection. Manual and scheduled collections count. Code-only pushes do not. A candidate must pass validation and advance to assembly. A genuine midnight retry is another pass.
- **Publication** counts verified releases per successful deployment, including code-only pushes. Verification must succeed and advance to the archive step. A midnight retry signal can exit cleanly while skipping that step.
- **Schedule** counts unique scheduled runs. The six-hour cron starts at 00:17, 06:17, 12:17 and 18:17 UTC. Only complete slots since the July 30 schedule change (`e2eaba9`) enter `completeSlots`. Earlier three-hour slots and partial window edges are excluded. At least one creation counts as an observed slot. `schedulesOutsideSlots` counts scheduled runs outside the evaluated slots. GitHub supplies the creation time. Delays can shift runs between slots, so a slot without a creation cannot establish that the scheduler failed.
- **Timing** includes first-attempt queue delay, duration per pass, time from deployment to verification completion, and time to the first matching probe. These last two observations include measurement delay. The audit matches commit and build time inside the attempt to estimate `sourceMinutesAtDeployment` and `guidanceMinutesAtDeployment`. Missing matches remain null. A probe made only after the forecast day changed cannot establish earlier local coverage, so its guidance estimate at deployment stays null.
- **Failures** include the failing step when available. Two consecutive acquisition failures at the same known host raise a local alert.

Keep the six-hour refresh interval during the baseline. Before any frequency experiment, review actual provider accounting, retry headroom, runner delays and unknown time. For a future comparison use another equal window and the same region and role. A proposed target is ten percentage points more current time or 95% current time, with no increase in rate limits or data regressions. The monitor alone cannot establish usage cost or a successful long-term result.

### Reading the December 31 workflow audit

The saved audit covers 2026-12-17 22:37:52 UTC through 2026-12-31 22:37:52 UTC. The December 31 workflow refactor (`add73d6`) kept the same schedule and introduced separate primary and recovery jobs.

| Event and layout | Attempts | Success | Failure | Cancelled | Incomplete |
| --- | ---: | ---: | ---: | ---: | ---: |
| Schedule, unclassified | 38 | 34 | 3 | 1 | 0 |
| Schedule, comparable | 1 | 1 | 0 | 0 | 0 |
| Manual, comparable | 1 | 1 | 0 | 0 | 0 |
| Push, comparable | 2 | 2 | 0 | 0 | 0 |
| All | 42 | 38 | 3 | 1 | 0 |

The three failures and one cancellation predate the job change. Their conclusions alone cannot identify the failed stage. Among the four comparable attempts, 2 of 2 collections qualified and 4 of 4 deployments passed verification. Those small samples cover only December 31. The 39 scheduled runs occupied 38 of 55 complete slots, with one run in the final partial slot. The 17 empty slots measure gaps in creation records. Continuous site availability and guidance freshness still require their own observation log.

For run `53028175017`, the RADOLAN source expired on January 1 at 02:50 UTC. The forecast day changed earlier, at 23:00 UTC on December 31 (midnight in Berlin).

| December 31, UTC | Source minutes left | Guidance minutes left |
| --- | ---: | ---: |
| Deployment at 19:54:20 | 415.67 | 185.67 |
| First probe at 22:32:03.663 | 257.94 | 27.94 |

This audit contained one successful probe and 1,343 empty probe slots. Only 5.81 minutes elapsed between that check and the report cutoff. The other 20,154.19 minutes of the 14-day window remained unknown.

To reanalyse a saved audit offline, call `summarizeRuns(audit.pipeline.attempts, Date.parse(audit.start), Date.parse(audit.end))` from `scripts/monitor-runs.mjs`. It reuses the recorded attempt metadata and makes no requests.
