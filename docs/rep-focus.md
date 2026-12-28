# Individual coaching from recurring evidence

Apply `20261228000101_rep_focus.sql` after the canonical coaching migrations. It adds a service-only read function and two internal helpers. No backfill or model request is required. The edge handler must authorize the call first and obtain the organization and rep identifiers from that call.

```ts
import { loadRepFocus } from "./rep-focus.ts";

const focus = await loadRepFocus(admin, organizationId, repId, callId);
```

A result contains the canonical skill, missed count and opportunity count. Use it to prioritize coaching when the current exchange supports that skill. A historical pattern cannot establish what happened on this call, authorize contact or prove a change in sales outcomes. Keep current refusals and evidence checks in place. On null, omit this context and continue the ordinary analysis.

## Which calls qualify

- The target must be completed, dated, in scope and have a transcript. Excluded calls, inactive or excluded reps, a disabled sales context and detected opt-outs suppress personalization.
- Read the latest 50 completed, included calls for this rep in this organization strictly before the target within 60 days. Order by recorded start time. A missing time stays unknown, including on manual uploads. Never substitute import time.
- Reuse canonical verification for the current transcript and run. Require complete review, matching speaker attribution and anchored rep and buyer evidence with medium or high confidence. Drop runs with open disputes or rejected findings. An upheld finding remains eligible.
- Check opt-out indicators on both target and history, including legacy speaker segments. The language check is conservative and cannot detect every refusal. Only per-skill counts and relative call order leave the database.

## How a focus is selected

Each skill needs five opportunities across at least three calls. Require misses on two or more of the last four calls with evidence for that skill. Two consecutive eligible calls without a miss retire the focus. Calls without an opportunity do not count as recovery.

Rank by the share of recent calls with misses, then the share across history, the average within-call miss rate, recency of the last miss and number of contributing calls. Canonical order breaks ties. Return actual totals across eligible history. Duplicate or malformed samples, sparse evidence and unavailable storage return null.

## What the rep sees

In personal follow-up review, the rep sees how often they used the skill in their last five opportunities and can open the latest missed example or, after five successes, the latest observed example. This uses the existing authorized plan timeline. It has its own time window and does not expose the private history query. Hide the summary when the sample is sparse, stale, pending, disputed, mixed across protocols or missing a safe matching example.

## Local checks

```sh
node_modules/.bin/vitest run src/lib/__tests__/rep-focus.test.ts src/lib/__tests__/rep-focus-storage.test.ts src/components/bylda-v2/live/RepProgress.test.tsx
node_modules/.bin/tsc --noEmit
```

The storage fixtures use a disposable PGlite database. They test selection and data boundaries. Production coverage, latency and coaching effectiveness require separate evaluation.
