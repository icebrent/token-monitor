# Historical Codex parser cross-validation

This note documents the retired local JSONL parser. The desktop monitor now
reads account usage through the official Codex CLI. Do not use the historical
method to infer current account totals.

## Comparison method

The historical check compared tokscale 4.6.1 with the native parser on the
same input. Normalize the session identifiers before grouping by model, day
and reporting window. Compare each usage component independently. When
totals differ, check the cumulative snapshots in order before attributing a
difference to rounding or missing events.

The check found that summing latest-turn fields could undercount the
cumulative counter. The parser therefore preferred cumulative differences
and used latest-turn fields only when cumulative data was absent. The
collector also attempted external pricing requests, which conflicted with
offline operation.

## Synthetic example

Every value below is invented. Start at zero and assume no counter resets.

| Event | Cumulative total | Latest turn | Cumulative increase |
| --- | ---: | ---: | ---: |
| A | 100 | 100 | 100 |
| B | 160 | 40 | 60 |
| Repeated snapshot of B | 160 | 40 | 0 |

At B, adding the latest turns gives 140 while the cumulative total is 160.
The repeated snapshot adds nothing to the cumulative total. Summing its
latest-turn field again would raise the naive total to 180.

Use synthetic fixtures for published examples. Keep local identifiers,
timestamps, raw events and actual account totals out of reports.
