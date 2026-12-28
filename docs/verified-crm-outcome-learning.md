# Verified CRM outcome learning

Bylda can surface a historical association between a verified call behavior and a linked opportunity’s recorded win rate. The signal is optional, uses aggregate counts, and does not change call scores, provider data, prompts or playbooks.

## Eligibility and timing

Each example starts with an active opportunity link for one representative and one workspace. The call, linked buyer, current lead, provider identity and explicit link must agree. HighLevel also requires a verified inventory snapshot and buyer match. The active link constraint allows one index call per provider opportunity, and repeated observations cannot add votes to a deal. A skill enters the comparison only when its verified observations are uniformly performed or uniformly missed. Mixed, disputed, low confidence, stale and incomplete evidence is withheld.

The label is the latest provider state available at the cutoff. Only terminal `won` and `lost` count. General CRM update times, rep or manager dispositions, meetings, abandonment and unverified claims supply no label. The code needs an explicit transition time or provider close date after the call. A date-only close is counted only after the full UTC day elapsed. To keep the call measurement independent of the result, the matching transcript review must have completed before the earliest possible close. The call, link, provider snapshot, and any required inventory verification must have been known before the cutoff. Later snapshots cannot supply earlier labels. A link that has since been removed or whose identity no longer matches is withheld even on replay.

The signal uses the 180 days before the target call started. The target needs a real timestamp, assigned rep, and verified workspace contact. Examples sharing the target’s buyer are excluded. The current enabled sales profile version must have been in force for the target and each example call. The review must also carry that exact version in its saved source receipt. Evidence made before version receipts were recorded does not get backfilled. Legacy speaker evidence requires a nonempty speaker-segment snapshot that exactly matches the retained transcript. Matching plain text alone cannot verify who spoke.

## Integration contract

The service-side helper is:

```ts
loadOutcomeSignal(admin, organizationId, repId, callId, version): Promise<{
  skill: CanonicalKey;
  wins: number;
  total: number;
  comparisonWins: number;
  comparisonTotal: number;
} | null>
```

The Edge caller must independently authorize the target call and derive the tenant, rep and enabled profile from verified server state. The database checks their consistency again. The helper returns at most one skill with at least 12 verified terminal deals in each group, at least three wins and three losses across the two groups, and an observed difference of at least 15 percentage points favoring the performed group. Ties favor the larger minimum group, then sort by canonical skill key. Unavailable data, malformed responses and insufficient support return `null`.

When used in coaching, present counts as an observation about the representative’s past verified calls. For example, “In your previously linked deals, the recorded win rates were 9 of 12 when the behavior was observed and 3 of 12 when it was missed.” Avoid claims that the behavior caused the difference, that repeating it will improve sales, or that the measured rates apply to unlinked opportunities. Deal mix, lead quality, product, follow-up and selection into linked terminal outcomes can all confound the comparison.

## Repeatable evaluation

Run the aggregate RPC with a service role in a backend or administrative job. No automatic schedule or write path is introduced.

```sql
select public.coaching_outcome_evaluation(
  -- Workspace UUID, representative UUID, exact sales profile version.
  :organization_id, :representative_id, :profile_version,
  -- Split marks the start of the holdout. Use fixed UTC times in saved reports.
  :training_cutoff, :evaluation_cutoff
);
```

Training uses the 180 days before the split and only information available before that split. Holdout calls occur from the split through the evaluation cutoff, a maximum of 180 days, and their labels must be available by that later cutoff. Holdout buyers found in the training set are excluded. Use the same version and explicit windows to compare reports. Record the time of each evaluation because mutable exclusions, withdrawn links, corrections and provider conflicts can remove rows from a replay.

The output shows the skill the training window alone would select, per-skill training and holdout totals, holdout wins, and two Brier scores when the training thresholds are met: separate behavior-group probabilities and a pooled historical probability. Both use add-one smoothing. Lower Brier is better, and small holdouts should be treated as descriptive. There is no scored holdout when verified training or validation labels are missing. Counts are per skill, and the same linked deal can appear in different skill rows. The report measures association and probability calibration on verified deals, not intervention lift.

Production coverage was not measured in this work. Legacy profiles without version receipts, later transcript analyses, missing links, missing close dates and insufficient terminal labels can all yield no result. Current Close ingestion does not establish a terminal transition date from its general change timestamp. It can only contribute once a verified close date or status transition is recorded. A historical close date also provides no second-level ordering within that day. The date handling intentionally withholds examples whose pre-close ordering cannot be established.
