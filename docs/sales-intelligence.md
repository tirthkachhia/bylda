# Bylda sales intelligence

This release adds a versioned teaching library, saved team preferences, individual practice selection and verified outcome evaluation to the existing Terra and Luna workflow. It does not train model weights. All 14 exercises in `sales-methods.ts` were written for Bylda. They are original training suggestions. They do not represent a licensed course, a named trainer, or a proven conversion improvement.

## How to try it

Open **Settings → Offer & coaching → Team examples** as a manager. Select an exercise and choose **Add to playbook**. Edit the draft, then test a fictional buyer phrase. This preview runs in the browser. It shows how the current draft matches, before any rep-specific history or assignment. Saving a new version still requires the existing manager permission. When the offer changes, review paused examples before re-enabling them.

Use distinct lines with the stage headings below. A heading can introduce a section. Keep each complete preference under 301 characters. The selector skips risky and oversized notes rather than cutting out conditions.

| Stage | Practice decisions |
| --- | --- |
| Opening | Explain the purpose or give time back to a busy buyer |
| Discovery | Trace a recent example, establish impact or check understanding |
| Qualification | Distinguish a messenger from someone who can describe the decision |
| Presentation | Explain one relevant capability or answer an information request |
| Objections | Explore the cost comparison, switching effort or current solution |
| Closing | Preserve a pause or confirm the missing detail of a welcomed next action |

For example, try “That’s above our budget.” A team selling payroll might ask which processing and support costs the buyer is comparing. A team selling installation services might ask whether the concern is equipment or installation. The method is the same. Neither suggestion makes the quoted price or a sale a confirmed fact.

## Sources and practice

Open **Explore lessons and sources** to search by situation, author or title. Filter by stage to find practice exercises, or leave the stage open to include manager topics like team hiring and offer design. The first catalog includes 82 original lessons and 35 public references. The 64 manager lessons are for planning. The remaining 18 can guide practice. Reference links lead to external material, which may require purchase. The catalog contains Bylda’s own applications of public principles.

A practice match requires a compatible exercise and a cue in a cited buyer turn. Automatic analysis keeps the reviewed rehearsal and may attach a source reference. Only a local test writer may receive one original hint of at most 260 characters. The catalog alone never triggers a request. It sends no third-party text or links. Reading matches are suppressed for opt-outs, protected deferrals and restricted contact. The server records the catalog revision, lesson ID and source IDs. The browser resolves links from its own matching revision and hides stale references.

**Related reading** means the exercise kept its reviewed wording. In local testing, **Guidance supplied for this rewrite** means the request included the hint and the returned wording passed validation. It does not prove the hint improved the result. Rewrites can be rejected for invented problems or dates, repeated handoff summaries, and questions that ask the buyer to restate a known support requirement. These checks cover tested cases and still require review of unfamiliar phrasing.

## What can change

The existing call analysis establishes evidence, observations, the rep response, the buyer need and the handoff. For a supported full review, the new code selects practice only after that result is available. It cannot add a rehearsal that the original reviewer withheld. Stage corrections still require their own evidence review. Ask, historical reporting and independently verified grades continue to use the conversation as evidence.

The app reads the rep’s active assigned playbook, or the sole active workspace playbook when there is no assignment. It verifies workspace and version on every lookup. A saved profile can also supply a matching playbook line and an anecdotal example. The shared rehearsal prioritizes an applicable assigned note. A profile edit, assignment version change or dispute prevents reuse of mismatched practice. Historical grades stay in place. Reanalyse a stored call to generate a new shared exercise. Existing unversioned reviews are historical and are not rewritten automatically.

The browser shows the selected practice focus and self-check. The automatic path never invokes the optional Terra writer. A saved practice is rechecked against buyer permission and geography on read. The app withholds incompatible scripts while retaining the verified finding and action. An old experimental rewrite without recoverable original wording is also withheld outside its test environment.

For a local experiment, set `BYLDA_PRACTICE_WRITER_TEST_ORG` to the exact test workspace UUID on a loopback backend. Only an authenticated internal worker may generate a candidate. The offline smoke test uses mock.invalid and a simulated provider. The server records the policy and joint prompt version in the snapshot. No client field enables a rewrite. Remove the setting after testing. The request has a 12-second limit and no application retry. It receives bounded coaching context and simulated rehearsal text. Historical transcript excerpts, CRM IDs and prior call counts are not included in the rewrite. Incomplete output, unsafe wording, contradictory terms, timeout or insufficient lease time keep the original wording. The local checks cannot establish that every valid paraphrase is useful or factually correct. Inspect fresh examples before broad release.

## How personalization learns

- [Rep focus](rep-focus.md) requires at least five opportunities over three calls and recurring misses. Two clean consecutive eligible calls retire an old focus. New manual uploads retain an explicit call occurrence time, if supplied. No date is inferred for old undated calls. Under **Calls → Data checks**, an admin can preview a local provider log. Only unambiguous matches with a confirmed occurrence time are eligible for repair.
- [CRM evidence](verified-crm-outcome-learning.md) requires authorized provider-linked terminal outcomes. At least 12 examples per group and a gap of at least 15 percentage points are required. A recommendation is an observed association. It does not determine whether the current buyer purchased.
- Buyer limits take precedence. A recurring skill and then a verified CRM signal can prioritize exercises supported by the current buyer’s words. The app omits signals when the query fails, takes too long or lacks sufficient history. Uploaded CSV counts and manager anecdotes do not enter the verified cohort.

## Rollout and ongoing checks

Apply migrations in order after the existing coaching and CRM schema. The three new migrations end in `verified_outcome_learning.sql`, `rep_focus.sql` and `coaching_outcome_monitor.sql`. The last requires the existing private coaching operations schema and pg_cron. Deploy the updated import-call, coaching-canonical and coaching-practice functions with the frontend. Rebuild any other ingestion function that uses the shared importer. Check the existing coaching mode and provider credentials in the target environment. No live infrastructure changes are made by the local tests.

The scheduled job processes up to 25 active linked rep profiles every 15 minutes, with a single snapshot per UTC day. It keeps 90 days of aggregate results in a private table. Each snapshot compares earlier behavior-specific win rates with a pooled rate on later, distinct buyers over a 30-day window. Lower Brier scores indicate better probabilistic predictions. Check the selected skill only on unseen buyers and report the sample size. Overlapping daily windows are not independent samples. Small cohorts may have no score. A change in observed conversion rates cannot demonstrate causal impact without a controlled rollout.

Inspect the private operational table in an administrative session. No customer-facing permissions are added.

```sql
select evaluated_on, profile_version, report->>'state' as error_state,
       report->>'trainingSelectedSkill' as selected_skill,
       report->'rows' as performance
from coaching_ops.outcome_history
order by evaluated_on desc limit 25;
```

Monitor the core spend and failure receipts in [coaching operations](coaching-operations.md). The optional rewrite is metered as canonical usage under `tailor_rehearsal`. Measure it on fresh calls before claiming a per-call price. For rollback, unschedule `bylda-coaching-outcomes` and revert the three handlers and frontend together. Retain the private evaluation history according to the workspace retention policy.

## Reproduce the local checks

```sh
node --experimental-transform-types scripts/coaching-intelligence-smoke.mjs
node_modules/.bin/vitest run
node_modules/.bin/tsc --noEmit
node_modules/.bin/vite build
```

The smoke test uses the application handlers with simulated storage, profiles and provider output. Database suites use disposable PostgreSQL fixtures. These tests establish routing and evidence isolation. Live conversion impact, new model wording and production cost require separate measurement.
