# Freeze a HeatLens forecast offline

This is the capture step of the [validation protocol](validation-protocol.md). It records what was available for a decision. A captured temperature still needs an independent observation before anyone can calculate forecast error.

## Evidence needed

Keep the original [verified release archive](heatlens-release.md), its code and matching spatial inputs. The archive directory must contain `build-info.json`, `manifest.json`, `forecast.json` and `live-site-verification.json`. Keep the original local monitor log separately. Neither the archive alone nor an observation on a later visit proves what appeared at 18:00.

For Berlin day D, release verification must have **finished by 18:00:00**, the nine-day forecast must be anchored on D and the required sources must still be valid. The local `heatlens-monitor.mjs` log must show a successful probe started and completed within the **18:00 minute** in Europe/Berlin. The probe must match the release, commit, generation time and all four source clocks. Conflicting probes in that minute invalidate the capture. A periodic monitor can miss the minute.

## Extract the rows

With those files already on disk, run the following command using the actual archive directory and Berlin date.

```sh
node scripts/freeze-forecast.mjs --archive artifacts/verified-release --day YYYY-MM-DD
```

The default log is `artifacts/monitor/observations.jsonl`. Pass `--probes PATH` for another preserved JSONL log. Extraction can happen later. `cutoffAt` is the decision instant, `frozenAt` is the actual probe completion and `processedAt` is the local extraction time. Preserve these original files. The script checks internal consistency and the forecast digest, but cannot authenticate manually edited local evidence.

Outputs stay under the ignored `artifacts/forecast-freeze/` directory.

| Path | Meaning |
| --- | --- |
| `observed/YYYY-MM-DD.json` | One accepted capture. An existing file blocks another write. |
| `rejected/YYYY-MM-DD-*.json` | Missing evidence, a late release, expired sources or another failed check. The command exits unsuccessfully and saves the reasons without forecast rows. |
| `replay/YYYY-MM-DD.json` | Add `--replay` to exercise the pipeline without a cutoff probe. Release checks still apply. The test has no freeze time and zero rows eligible for matching. |

Each accepted file contains the shared forecast digest, provider, source model, HeatLens version, commit, source clocks, verification time and quarantine list. The upstream model run time remains unknown. The 614 basins each have six rows for calendar leads D+1 through D+6. Rows retain the original daily maximum in °C, forecast point, elevation in metres and input station ID. Quarantined basin-days and incomplete locations keep their values and exclusion reasons. No station outcomes are fetched or inferred.
