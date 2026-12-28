# Experimental checks for sales commitments

This experiment runs on the 4aff7dd review path in a separate worktree. It tests how the app handles claims in a proposed next action, a secondary detail, and a role-play. The original model responses, blind scores and release branch stay unchanged. No new inference is required.

## Run

Use Node 24 from this checkout.

```sh
node --test scripts/coaching-claim-fixtures.test.mjs
BYLDA_CLAIM_CHECKOUT=../app node --test scripts/coaching-claim-fixtures.test.mjs
```

The second command compares against an adjacent checkout pinned to 4aff7dd. The synthetic suite deliberately challenges that baseline. It passed 16 of 42 before the changes and 42 of 42 on this branch. The cases were written to exercise identified weaknesses. They cannot estimate how often an error occurs in production.

## What the checks do

- Check the object, actor, status, channel and date of concrete commitments against cited evidence. A reported decision can remain attributed to its speaker. An intervening correction can invalidate earlier evidence.
- Keep supported parts of the handoff when a separate clause fails. For example, accepting a call on Thursday does not establish delivery of a quote that day.
- Suppress a practice that treats a possible obligation as established, supplies an unsupported deadline or assumes a specific eligibility concern without a buyer cue.
- Keep an explicit uncertainty statement and a conditional follow-up when the buyer reports an action. An external determination still requires independent evidence.

## Frozen replay

The new checks were applied locally to previously saved outputs. No grading panel rescored them. The 36-call experiment is a subset of the 49-call archive, with a different model response set.

| Result | Observed change |
| --- | --- |
| 36 experimental responses | 33 scripts remained, with unchanged wording. Two previously shown practices were withheld. One case already lacked a practice. |
| Cases 4 and 21 | Suppressed the unverified applicability and part-time eligibility branches. This reduces coverage and does not supply better replacement coaching. |
| Case 9 | Kept the cautious answer and its hypothetical follow-up. The original reviewer disagreement remains unresolved. |
| Case 25 | Kept permission to receive an email. Removed the inferred contents and sender. This conservative reduction needs independent review. |
| Case 34 | Kept the confirmed callback and a possible specialist quote, without promoting readiness to a promised quote deadline. |
| Earlier 49-call handler replay | 51 prior request fingerprints matched. All 46 previously served rehearsals kept their wording. One handoff changed, on 25. No new writer calls. |

## Limits

These English-language patterns screen selected claims. They cannot establish legal compliance, prove real-world approval or validate every paraphrase. They do not validate the separate need and coaching fields, modify historical stored packets or change skill observations. Actor changes across turns, split sentences, negation and unrelated corrections remain risks. Only selected handoff fragments can be recovered when one clause fails. The conservative behavior may lose useful content. Require fresh held-out review, including false suppression and retained callback detail, before considering any release.
