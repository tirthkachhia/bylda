# Experimental checks for sales commitments

This experiment runs on the 4aff7dd review path in a separate worktree. It tests how the app handles claims in a proposed next action, a secondary detail, and a role-play. The original model responses, blind scores and release branch stay unchanged. No new inference is required.

## Run

Use Node 24 from this checkout.

```sh
node --test scripts/coaching-claim-fixtures.test.mjs scripts/coaching-commitments.test.mjs
BYLDA_CLAIM_CHECKOUT=../app node --test scripts/coaching-claim-fixtures.test.mjs scripts/coaching-commitments.test.mjs
```

The second command compares against an adjacent checkout pinned to 4aff7dd. The synthetic suite deliberately challenges that baseline. The original 4aff7dd release baseline passed 17 of the first 52 checks. This branch passed all 52, plus 100 additional commitment checks. The cases were written to exercise identified weaknesses. They cannot estimate how often an error occurs in production.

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
| Case 25 | The first experiment falsely suppressed the buyer’s option to forward an email. Both updated replays preserve that option and the possible specialist sender. Neither confirms quote contents. |
| Case 34 | Kept the confirmed callback and a possible specialist quote, without promoting readiness to a promised quote deadline. |
| Earlier 49-call handler replay | 51 prior request fingerprints matched. All 46 previously served rehearsals kept their wording. One handoff changed, on 25. No new writer calls. |

## Case 25 review

The buyer explicitly permits an email and says they could forward it to their accountant. The representative mentions having a specialist send the email, but a masked interruption makes the commitment uncertain. The quote arose separately. The current check reports the role as a possibility and leaves timing and attachments unspecified. A seller suggesting a forward cannot establish that the buyer offered to do it. A reference to forwarding an invoice cannot establish permission to forward the email.

## Commercial commitments

The separate commitment suite checks the wording of next actions, details and rehearsal questions. It passed 31 of 100 on the previous experimental commit db97bcd and 100 of 100 after the change. Four of the new cases pass synthetic model output through the full joint reviewer and saved read. Tests run offline.

A supported promise needs evidence for who will do what, the item involved and any named recipient, condition, amount, deadline or delivery channel. The source must distinguish a planned action from one already completed. A reported promise stays attributed. A later correction may invalidate the old statement. Another party’s request, a question, or a date for an unrelated action cannot supply the promise. For example, “The manager will send the contract today” fails when the rep only offered to check. The same claim passes with an explicit statement from the rep that their manager will send it today.

The previous experiment and this change produced identical serialized outputs on the cached 36-call comparison and the 49-call handler replay. The latter compared canonical packets and read responses, including all 46 retained scripts and five reading references. This establishes regression coverage on these known inputs. It does not demonstrate better coaching or customer outcomes.

## Limits

A qualifier on a different assertion does not authorize an unsupported filing obligation. The additional checks cover explicit English commercial predicates and common documents, service actions and payments. A bounded vocabulary cannot resolve every noun, implicit subject, multi-turn pronoun, date expression or paraphrase. Splitting sentences or combining multiple conditions and actions can still cause false acceptance or suppression. The gates run at generation time. Existing saved claims do not get rewritten.

These English-language patterns screen selected claims. They cannot establish legal compliance, prove real-world approval or validate every paraphrase. They do not validate the separate need and coaching fields, modify historical stored packets or change skill observations. Actor changes across turns, split sentences, negation and unrelated corrections remain risks. Only selected handoff fragments can be recovered when one clause fails. The conservative behavior may lose useful content. Require fresh held-out review, including false suppression and retained callback detail, before considering any release.
