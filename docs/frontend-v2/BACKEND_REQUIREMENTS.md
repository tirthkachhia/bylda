# Backend requirements

> Current backend/live integration: [HANDOFF_IMPLEMENTATION.md](HANDOFF_IMPLEMENTATION.md) records the subsequently authorized implementation, contracts, verification and remaining acceptance. The original frontend-only status below is historical.

Source verification means repository inspection only, not a deployed capability test. Dearth owns backend changes. No capability is classified as missing merely because the V2 adapter is unconnected. Every proposed requirement needs his review.

## 1. Authentication and recovery (P0)

- Required functionality: Authenticated identity, authorized workspace, recovery status.
- Existing verified support: Existing auth routes, AuthProvider, AuthenticatorGate and Supabase client.
- Missing or unverified support: Wire approved presentation to existing handlers; recovery-code support requires verification.
- Inputs: Session and MFA state; approved redirect.
- Outputs: Authenticated identity, authorized workspace, recovery status.
- Business and permission rules: No guest identity, no mock token, no production bypass.
- Dependencies: ProtectedAppLayout and existing auth tests.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Unauthenticated /app/v2 redirects; role query cannot grant manager access.
- Responsible owner: Frontend mapping + Dearth verification.

## 2. Organization/workspace onboarding (P0)

- Required functionality: Provisioned organization membership or validation error.
- Existing verified support: Existing onboarding route and FigmaSetupScreens.
- Missing or unverified support: Reconcile canonical steps and existing provisioning; no replacement service.
- Inputs: Authorized owner, organization/team/context/timezone drafts.
- Outputs: Provisioned organization membership or validation error.
- Business and permission rules: Owner-scoped creation; invitations require explicit authorization.
- Dependencies: Existing auth/workspace.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Real authorized test org can finish setup without losing membership.
- Responsible owner: Dearth.

## 3. Invitations and team roles (P0)

- Required functionality: Per-recipient invitation/expiry and server-granted role.
- Existing verified support: Existing team-invite edge function, reps/team queries and role lookup.
- Missing or unverified support: Expiry, reissue and canonical member-access state mapping need verification.
- Inputs: Authorized inviter, recipients, workspace and role.
- Outputs: Per-recipient invitation/expiry and server-granted role.
- Business and permission rules: Server authorizes grants; own/shared versus team access enforced everywhere.
- Dependencies: Organization membership.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Expired invite cannot grant access; representative cannot query private peer evidence.
- Responsible owner: Dearth.

## 4. Call ingestion and jobs (P0)

- Required functionality: Stable call/job ID and actual processing stage/error.
- Existing verified support: Existing import-call, call upload and ReadyMode integration sources.
- Missing or unverified support: Attach V2 import UI to existing importer; multi-file recovery and limits need confirmation.
- Inputs: Consent, authorized file/provider, source metadata.
- Outputs: Stable call/job ID and actual processing stage/error.
- Business and permission rules: Do not simulate upload or advance real jobs with timers.
- Dependencies: Source connection, consent.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Retries do not duplicate processed calls; failed file does not re-upload successful files.
- Responsible owner: Dearth.

## 5. Call library and search (P0)

- Required functionality: Calls, total, nextOffset; deterministic order.
- Existing verified support: loadCoachingCallsPage verified; source pagination and hydration.
- Missing or unverified support: V2 maps successive existing-client pages with stable IDs; connect server search/filter semantics and verify authenticated hydration.
- Inputs: Org, authorized rep, since, offset; proposed richer search/filter.
- Outputs: Calls, total, nextOffset; deterministic order.
- Business and permission rules: Rep ID derived from authenticated link; shared access checked by server.
- Dependencies: Membership; call hydration.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Large library search never broadens representative scope or duplicates pages.
- Responsible owner: Dearth.

## 6. Playback and transcript (P0)

- Required functionality: Secured media, speaker segments, transcript coverage and snapshot identity.
- Existing verified support: Existing CallRecording, CallDetail, segmentLines and source-navigation.
- Missing or unverified support: V2 links existing review; canonical playback/layers need adapter.
- Inputs: Authorized call/run/source reference and nullable seconds.
- Outputs: Secured media, speaker segments, transcript coverage and snapshot identity.
- Business and permission rules: Unknown timestamp stays unknown; summaries never masquerade as transcript.
- Dependencies: Call access; storage authorization.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Evidence source opens retained snapshot at authoritative time or explains missing source.
- Responsible owner: Dearth.

## 7. Behavioral events and eligibility (P0)

- Required functionality: Observed/eligible counts with source references and period.
- Existing verified support: Existing behavior-analysis runs/events and workspaceIntelligenceQuery.
- Missing or unverified support: Map canonical five behavior axes to existing families; review denominators.
- Inputs: Versioned taxonomy, opportunities, event evidence and exclusions.
- Outputs: Observed/eligible counts with source references and period.
- Business and permission rules: Unobservable/incorrect/excluded evidence does not enter denominator.
- Dependencies: Analysis outputs; source versions.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Every displayed rate matches eligible source rows; zero versus unavailable is preserved.
- Responsible owner: Dearth.

## 8. Representative feedback (P0)

- Required functionality: Personal finding, strengths, recommendation, limitations and evidence.
- Existing verified support: Existing DailyIntelligence, behavior feedback and rep-linked call clients.
- Missing or unverified support: Map canonical feedback/home; distinguish correction from deletion.
- Inputs: Authorized own calls, reviewed observations and explicitly shared examples.
- Outputs: Personal finding, strengths, recommendation, limitations and evidence.
- Business and permission rules: Personal data and peer examples authorized at server.
- Dependencies: Evidence; role mapping.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Representative can inspect own finding and flag interpretation without team-data exposure.
- Responsible owner: Dearth.

## 9. Manager aggregation and comparisons (P1)

- Required functionality: Team landscape, representative profiles, deltas and supporting cohort.
- Existing verified support: Existing workspace intelligence, summarizeWorkspace, feedback and manager queries.
- Missing or unverified support: Canonical aggregation mapping and comparability require validation.
- Inputs: Authorized cohort, period, comparable context/version.
- Outputs: Team landscape, representative profiles, deltas and supporting cohort.
- Business and permission rules: No rankings or AI performance score; retain denominators/confounders.
- Dependencies: P0 evidence and role access.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Team rates and period comparisons are reproducible and scope-correct.
- Responsible owner: Dearth.

## 10. Immutable report snapshots (P1)

- Required functionality: Dated immutable report chapters, measurements, evidence and limits.
- Existing verified support: Existing coaching_reports, useSavedReports and report-views.
- Missing or unverified support: Map current stored report schema; do not invent snapshots for unavailable previews.
- Inputs: Report ID, authorized scope, period, input snapshot and version.
- Outputs: Dated immutable report chapters, measurements, evidence and limits.
- Business and permission rules: Archive/email/PDF use same report ID/version; new analysis creates later version.
- Dependencies: P0 evidence; P1 aggregation.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Three presentations reproduce the same snapshot and never expose another rep.
- Responsible owner: Dearth.

## 11. Report schedules, delivery, share and export (P1)

- Required functionality: Confirmed schedule/delivery/share/export status and artifact identity.
- Existing verified support: Existing ReportSchedules, DeliveryChannels and report edge functions.
- Missing or unverified support: Verify existing scheduler/export coverage; server PDF and shared delivery binding require review.
- Inputs: Report/schedule ID, recipients, timezone and permissions.
- Outputs: Confirmed schedule/delivery/share/export status and artifact identity.
- Business and permission rules: Authorization rechecked per recipient and source; default Monday 08:00 workspace zone.
- Dependencies: Immutable report, membership, server jobs.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Actual authorized delivery/export references same snapshot; duplicate request is idempotent.
- Responsible owner: Dearth.

## 12. Development objective lifecycle (P2)

- Required functionality: Assignment, acceptance, observation, review, completion and follow-up state.
- Existing verified support: Existing coachingAssignmentsQuery/create/update assignment source.
- Missing or unverified support: Reconcile canonical full lifecycle with existing assignments; missing state support requires review.
- Inputs: Objective identity/version, participants, behavior, baseline and window.
- Outputs: Assignment, acceptance, observation, review, completion and follow-up state.
- Business and permission rules: Preserve identity/participants/eligibility; expected-version writes; no premature completion.
- Dependencies: P0 events; authorized participants.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Assignment through follow-up preserves same object and rejects stale/insufficient review.
- Responsible owner: Dearth.

## 13. Behavioral measurement and disputes (P2)

- Required functionality: Independent sample comparison and durable reviewed interpretation.
- Existing verified support: Existing behavior trend, feedback and collaboration modules.
- Missing or unverified support: Objective-bound measurement/window/dispute persistence needs mapping.
- Inputs: Eligible before/after samples, source exclusions and dispute reason.
- Outputs: Independent sample comparison and durable reviewed interpretation.
- Business and permission rules: No causal claim; overlapping periods not before/after; preserve original source.
- Dependencies: Objective lifecycle; source versions.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Incomplete transcript excluded; dispute preserves evidence; insufficient sample explains next step.
- Responsible owner: Dearth.

## 14. Ask retrieval, history and citations (P3)

- Required functionality: Answer with citations or insufficient evidence; scoped saved thread.
- Existing verified support: Existing coaching-ask, askWorkspace, AskSource and askHistoryQuery.
- Missing or unverified support: V2 live single-question adapter reuses existing API; context, citations/history and full thread integration need completion.
- Inputs: Authenticated scope, question/thread, source constraints.
- Outputs: Answer with citations or insufficient evidence; scoped saved thread.
- Business and permission rules: Own/shared or manager-authorized scope on every source; no fabricated citation.
- Dependencies: P0 source evidence; P1 report snapshots.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Follow-up restores context and every factual claim resolves to authorized evidence.
- Responsible owner: Dearth.

## 15. Ask structured snapshots and actions (P3)

- Required functionality: Review/executing/confirmed/failed/uncertain + authoritative status.
- Existing verified support: Existing Ask response; structured canonical action contract unverified.
- Missing or unverified support: Verify existing approval/action infrastructure before extending; no new endpoint asserted.
- Inputs: Typed snapshot, reviewed action, object version and idempotency key.
- Outputs: Review/executing/confirmed/failed/uncertain + authoritative status.
- Business and permission rules: Explicit review before writes; reconcile uncertain status before retrying.
- Dependencies: Thread history; objective/report actions.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Timed-out action checked by original key; no duplicate assignment or false success.
- Responsible owner: Dearth.

## 16. Buyer concerns and outcome associations (P4)

- Required functionality: Concern occurrence matrix, response groups and limitations.
- Existing verified support: Existing event assessments and call outcomes; canonical concern aggregation unverified.
- Missing or unverified support: Canonical buyer taxonomy and cohort mapping need confirmation.
- Inputs: Buyer-stated evidence, interpreted concern, stage exposure and outcomes.
- Outputs: Concern occurrence matrix, response groups and limitations.
- Business and permission rules: Separate observed speech/inferred intent; no causal/revenue conclusion.
- Dependencies: Events; accurate outcomes.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Counts are occurrences; unknown exposure not rendered as rate; concern resolved not a sale.
- Responsible owner: Dearth.

## 17. Contextual adaptability and advanced investigations (P4)

- Required functionality: Context-conditioned profiles, consistency and evidence investigations.
- Existing verified support: Existing rep history and behavioral trend sources.
- Missing or unverified support: Detailed designs retrieved; canonical query/aggregation requirements need review.
- Inputs: Comparable role/context segments, periods, sample/version.
- Outputs: Context-conditioned profiles, consistency and evidence investigations.
- Business and permission rules: Do not compare incomparable cohorts or infer personality.
- Dependencies: P0 events; P1 comparisons.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Small/unknown segments explain limits rather than display a precise score.
- Responsible owner: Dearth + frontend design follow-up.

## 18. Knowledge maturity, methodology and approval (P4)

- Required functionality: Observation/pattern/candidate/reviewed states, immutable history.
- Existing verified support: Existing playbooksQuery, playbookVersionsQuery, savePlaybookVersion.
- Missing or unverified support: Map canonical maturity/approval to existing versioned playbooks.
- Inputs: Versioned guidance, evidence references, visibility and authorized reviewer.
- Outputs: Observation/pattern/candidate/reviewed states, immutable history.
- Business and permission rules: Reviewed does not mean proven; no automatic organization publication.
- Dependencies: Evidence; org permissions.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Edit creates candidate version; approval cannot bypass authorization or alter earlier version.
- Responsible owner: Dearth.

## 19. Administration, health, billing and audit (P4)

- Required functionality: Actual source health, settings, plan and audit events.
- Existing verified support: Existing settings, integrations/status, subscriptions/Stripe and audit queries.
- Missing or unverified support: V2 production routes link existing pages; new presentations need verified adapters.
- Inputs: Authorized organization/account/source/subscription IDs.
- Outputs: Actual source health, settings, plan and audit events.
- Business and permission rules: Never infer connection health or simulate payment, role grant or deletion.
- Dependencies: Existing auth and service clients.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Unauthorized settings rejected; disconnected source recoverable; no fake audit event.
- Responsible owner: Dearth.

## 20. System states and responsive access (P0–P4)

- Required functionality: Recoverable presentation with retained selection and correct limitation.
- Existing verified support: Existing query errors, processing statuses and permission gates.
- Missing or unverified support: Connect actual adapter states individually; all canonical state references are now retrieved.
- Inputs: Actual loading/error/stale/partial/permission state.
- Outputs: Recoverable presentation with retained selection and correct limitation.
- Business and permission rules: No fixture fallback in live mode; no animated fake progress.
- Dependencies: All adapters.
- Processing/failure: preserve actual service/job state, reject unauthorized or stale writes, show recoverable errors; no demo fallback.
- Acceptance: Each failure distinguishes retry, permission, missing evidence and uncertain write.
- Responsible owner: Frontend + Dearth.

## Frontend continuation status

Existing-client call pagination and scoped Ask history/context/citation mapping are implemented and contract-tested in the isolated frontend adapter. Live authenticated acceptance, server filtering, full Ask orchestration and structured-action reconciliation remain open. Knowledge draft/review, recommendation planning, share/dispute and report delivery flows are explicitly local demonstrations or unconnected drafts, with no backend writes. Publications now share separate typed personal/team/manager snapshots and three-page personal print; production snapshot, authorized delivery/share and accessible server PDF still require existing-service integration.

All 202 canonical detailed references are now retrieved. Administration and system-state frontend specimens exist, but their account/provider/job/permission/audit state must come from the existing services. Treat the proposed Figma permission matrix as a review input, never an authorization implementation. Review-list membership changes must not delete conversation evidence. Canonical dispute exclusions require an authorized recalculation/versioning policy; immutable report redaction/deletion policy needs review. Separate illustrative coaching examples are not production objectives or collected future measurements.
