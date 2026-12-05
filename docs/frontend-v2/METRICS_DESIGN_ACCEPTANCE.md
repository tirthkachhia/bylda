# Canonical metrics and Figma acceptance

Current work follows the linked Bylda Product Experience master spec in file `JuALXH2nM1vIr3FIMiF5je`. The current master page embeds the canonical product frames; the original full-size frames were inspected directly.

| Reference                          | Required presentation                                                                                             | Implemented mapping                                                                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `4:451` Calls · Fingerprints       | Three-column conversation rows, purple polygon, dashed cohort reference, source finding and conversation metadata | Full filtered-cohort comparison; exact five-axis observed/eligible rates; gaps for unavailable axes; selected inspector retains exact counts                              |
| `4:705` Calls · Patterns           | Behavior group at left; supporting conversation rows at right                                                     | Five source-defined groups, full matching counts, distinct observed conversation counts, small-sample status and exact source navigation                                  |
| `5:950` Intelligence · Behavioral  | Occurrence, change, observations, representative spread, outcome association; selected evidence inspector         | All five metrics with actual rates/counts; comparable changes only; real rep dots; distinct-call recorded outcomes and explicit unknowns; supporting-source investigation |
| `2:16` Manager · Home              | Landscape cells with representative dots and team ticks; source developments                                      | Existing overview retained; canonical developments replace empty native categories; real cohort ticks and count labels                                                    |
| `6:482` Intelligence · Rep dossier | Colored-spoke profile, five position rows, progression and source-finding inspector                               | Separate profile chart retained; authorized rep selection, matching-period comparisons, full five-axis rows, progression and canonical source coverage                    |
| `6:1617` Report · Archive          | Editorial publication rows and source-bound report links                                                          | Existing shared archive composition retained; immutable report contents are not recalculated by current metrics                                                           |

## Backend contracts

`coaching_canonical_explorer(org, since, until, rep, search, outcome, calls)` computes the whole matching cohort on the server. Source pagination never supplies an aggregate denominator. Each row has current/previous samples, comparability, distinct observed calls, a recurrence threshold, representative samples, recorded outcome groups and up to twelve supporting conversation examples. The UI shows four examples before opening paginated investigation.

`read_coaching_canonical_sources` applies the same call, period, rep, text, outcome and behavior filters before pagination. It includes independently reviewed non-occurrences. Every source link pins call, retained run and source turn. Disputes and changed transcript sources are excluded from new aggregates without rewriting old reports.

Each outcome group counts distinct calls. A conversation containing both an occurrence and a non-occurrence may belong to both groups; they must not be summed into a unique cohort. Unknown dispositions are separate. No concern-resolution rate, revenue effect, ranking, tone or talk-ratio measurement is invented from these call outcomes.

Five observed opportunities across at least three distinct observed calls are required to label recurring occurrences. Period change additionally requires adequate eligible samples and identical observed rep cohorts in disjoint periods. An absent denominator remains not measured; zero with a positive denominator remains zero.

## Verification and remaining acceptance

- Local: 759 tests across 99 files, TypeScript, lint and production build. The SQL fixtures exercise tenant/peer boundaries, source changes, measured zero, full-cohort filters, distinct-call recurrence and same-run ordered sequences. UI checks cover all landscape columns, grouped source links, polygon shape, missing-axis gaps and rep comparisons.
- Database: both December 5 migrations applied to the configured Supabase project; production column compatibility checked.
- Live production verification after PR #17: all five landscape rates loaded (2/32 clarification, 34/37 premature, 83/85 discovery, 15/20 next-step, 45/75 listening). Representative spread contains real per-rep counts. No prior-window eligibility or recorded outcomes existed in this sample, so change and outcome associations correctly remain unavailable.
- Patterns: clarification investigation returned all 32 eligible observations and retained the same aggregate 2/32 count. Source navigation opened the exact call/run/turn. The four-example group preview does not limit its denominator.
- Fingerprints: 26 matching calls, nine with all five axes measured; others retain open axes. At 1440×900 the grid has three columns; at 390×844 it has one column and no document overflow. Selecting a fingerprint opens its exact counts; Escape closes the inspector and returns keyboard focus to the original conversation button.
- Mobile follow-up: retain representative/finding metadata in pattern rows and stack landscape metrics into readable labeled rows. Recheck after the follow-up deployment.
- Exact architectural background and original brand assets remain unavailable in the repository. An earlier browser asset download was explicitly blocked; no alternate download or substitute artwork is used.
- All 202 overlays, recovery states and complete authenticated onboarding/provider acceptance remain individually unaccepted. This document records the inspected metric screens, not a certification that every Figma state or every handoff dependency is complete.
- Google sender code is configured separately; active delivery still requires the support mailbox credential. No real email was sent as part of metric testing.
