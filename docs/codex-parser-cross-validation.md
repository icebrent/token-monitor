# Codex parser cross-validation

The native parser and tokscale 4.6.1 were compared using the same input.
Session keys were normalized before grouping by reporting window and model.
The comparison found a difference between the final cumulative snapshot
and the sum of individual turn counters. Personal usage totals, dates,
identifiers and counts are omitted.

## Synthetic example

If cumulative counters move from 0 to 100 and then 160, but latest-turn
counters are 100 and 40, the two methods yield 160 and 140 respectively.
These values are invented. A repeated cumulative snapshot adds nothing.

The native parser prefers cumulative differences and falls back to
`last_token_usage` when a cumulative object is absent. The previous collector
also attempted external pricing requests, which conflicted with offline use.
