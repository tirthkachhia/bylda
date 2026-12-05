# Authorized backend integration follow-up

## Current canonical metrics integration — December 5, 2026

The historical "no default mapping" statement below predates the subsequently authorized `canonical-v1` implementation. Migrations `20261203000001`–`20261203000003` install five independent product-default rules with explicit provenance, durable analysis chunks, retained exact sources, dispute exclusions and source invalidation. They preserve earlier workspace-approved revisions. These rules describe verified detected opportunities, not exhaustive exposure or validated commercial impact.

The subsequent metric presentation work is recorded in [METRICS_DESIGN_ACCEPTANCE.md](METRICS_DESIGN_ACCEPTANCE.md). Migrations `20261205000001`–`20261205000002` add full-filtered-cohort canonical exploration, representative spread, distinct-call recorded-outcome groups, ordered same-run sequences and behavior-filtered source pagination. Uploaded filenames are searchable through the same existing authorized call search.

Calls use polygon fingerprints and grouped pattern rows. People retain the separate colored-spoke profile and real comparison marks. The behavioral landscape exposes all five frequencies, observed/eligible counts, gated period changes, representative spread, recorded outcome groups and exact supporting sources. Home no longer substitutes empty legacy-family counts for available canonical observations.

Migrations `20261205000003`–`20261205000004` and the deployed analysis bridge/worker add durable native-analysis checkpoints, frozen context, source validation and leased atomic publication. A queue delivery runs one extraction or independent-review request before continuing in a fresh delivery. Explicit recovery resumes incomplete work; re-analysis of a completed run creates a fresh request. These deployment and live checks supersede the historical undeployed status below.

Current validation: 772 application tests across 101 files; TypeScript; ESLint with the ten existing refresh warnings; PostgreSQL-compatible tests for access boundaries, explicit zero, source freshness, filters, recurring-sample thresholds and exact sequence order. Production visual checks are recorded separately in the acceptance document; passing these checks does not certify all 202 design variants.

Presentation correction: [PR11_PRESENTATION_RESTORE.md](PR11_PRESENTATION_RESTORE.md) records the restoration of PR #11’s designed layouts around the live backend and its separate regression/browser checks.

This records the backend and live V2 work requested after PR #11 merged. It supersedes the original frontend-only integration status and protected-file boundary. The original design inventory and QA records remain historical evidence, not a claim that every Figma variant is accepted.

## Implemented capability and evidence

| Area                                  | Live implementation                                                                                                                                                                                                                                                                            | Verification and limits                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access and invitations (P0)           | Existing authentication, onboarding, MFA and server role gates remain authoritative. Pending identity-bound invitations expire after seven days and require acceptance before granting new membership. Workspace switching verifies the accepted membership.                                   | SQL tests exercise email identity, expiry, replay and revoked inviter access. No production account or auth bypass was used.                                                                                                                    |
| Calls and source navigation (P0)      | Independent 50-row queries; server search across authorized calls/transcripts/insights; rep, outcome, date and order filters; request cancellation; exact call/run/turn lookup; existing signed playback, transcript review and bulk-upload pipeline.                                          | Client tests cover pagination, filters, cancellation and relation failures. SQL tests verify literal search and access boundaries. Actual remote provider playback/upload requires test-service acceptance.                                     |
| Evidence and disputes (P0/P2)         | Latest complete analyses, real feedback and confidence controls; eligible native-family events; durable interpretation disputes and version-checked manager resolution. Original evidence is retained.                                                                                         | Partial, disputed and incorrectly reviewed events are excluded from new measurements and reports. Existing historical publications are immutable.                                                                                               |
| Intelligence and monitoring (P1/P4)   | Real native-family observations, buyer reactions and representative coverage. Optional approved behavior mappings drive exact server counts, contextual comparability and threshold monitors. Scheduler evaluates monitors; crossing notifications deduplicate and honor muting.               | No seeded five-axis scores, rankings, commercial-effectiveness claims or inferred exhaustive exposure. Comparison requires matching context and observed cohort; missing coverage stays unavailable.                                            |
| Rep publications and schedules (P1)   | Paginated archive and exact IDs; immutable completed snapshots with version, supersession, cadence, timezone and precise source boundaries. Manual generation has a request key. Daily/weekly schedules preserve local wall-clock time across DST and advance only under the active job lease. | Reader, email preview and browser print/PDF use one stored snapshot. Export is browser print, not a server-generated/tagged PDF. Preview does not send email. Existing delivery-channel handling remains authoritative.                         |
| Team publications (P1)                | Reviewed, saved compilation pins roster and exact rep publication IDs, deduplicates source calls, records missing members/windows and retains original content across later report or roster changes.                                                                                          | Roster is frozen **as of publication**, not reconstructed as historical membership during the source period. Incomplete/misaligned windows prevent aggregate behavior comparisons. Whole-cohort authorization is rechecked on read.             |
| Measured development (P2)             | Approved source definition, frozen baseline/cohort, participant acknowledgement, versioned lifecycle, server-derived observation sample, review/completion, follow-up window and result history. Existing assignments remain separate and accessible.                                          | Client-submitted counts cannot complete an objective. Sample/context/cohort changes or corrected baseline evidence yield no conclusion. A descriptive comparison does not establish coaching causation.                                         |
| Ask (P3)                              | Scoped question/answer history, retained run citations, follow-up source preference, pinned report evidence and typed snapshots. Narrow explicit objective/monitor requests produce a server review proposal; confirmation executes once with durable status reconciliation.                   | No effects before review/confirmation. Tests exercise stale versions, baseline changes, lost responses and original-key replay. Unsupported/custom action requests use ordinary evidence-grounded Ask instead of silently inventing parameters. |
| Knowledge and methodology (P4)        | Personal drafts, review candidates, approval/change requests/rejection and immutable revision history. Editing retains the prior published revision. Source access is checked on every read/review. Owner/admin can explicitly publish versioned behavior mappings.                            | Workspace publication never grants access to a private source call. Disputed evidence blocks new approval. Knowledge candidates are distinct from existing playbook versions.                                                                   |
| Administration and data controls (P4) | Actual member roster, source/subscription state, existing team/settings/delivery components and secure settings links. Notifications are workspace scoped. Workspace export includes authorized projected objectives, knowledge and team publications.                                         | No synthetic billing, health or audit records. Personal/private-source knowledge is not exposed by a raw service-role export. Existing owner-confirmed deletion flow remains in place.                                                          |

## Source mapping and contracts

Live domain queries/components are under `src/components/bylda-v2/live/`; they use independent loading, error, retry and pagination boundaries. A fresh query cache is created for each organization/user/role/representative context. Synthetic fixtures remain confined to the demonstration service.

New database API is defined by migrations `20261201000001` through `20261201000008`, in that order:

1. `coaching_search_calls`, interpretation-dispute open/review, scoped notifications.
2. Immutable report identity; `save_coaching_report_schedule`; timezone-aware leased schedule completion.
3. `publish_coaching_behavior_definition`, `preview_coaching_objective`, `list_coaching_objectives`, `save_coaching_objective`, `acknowledge_coaching_objective`, durable `coaching_action_status`.
4. `coaching_behavior_landscape`, `save_coaching_monitor`, service-only `evaluate_coaching_monitors`.
5. `list_coaching_knowledge`, `save_coaching_knowledge`, immutable knowledge revisions.
6. Service-issued invitations and authenticated `accept_coaching_invitation`.
7. `prepare_coaching_action`, `check_coaching_action`, `execute_coaching_action`; action/snapshot history fields.
8. `publish_coaching_team_report`, `list_coaching_team_publications`, `coaching_team_publication`.

All new definer routines pin their search path and check authenticated workspace/role/source scope; private helpers and raw private tables are not exposed to authenticated callers. Writes with durable receipts commit the receipt and effect in the same transaction. Reusing a key for a different payload fails. Status reads reauthorize current access rather than returning old privileged payloads.

The canonical five axes have **no default mapping**. In Development → Methodology, an owner/admin must approve each desired family/stage eligibility rule, its definition and evidence minimums (at least five selected events across three calls). These are configurable minimums, not a validation claim. The current three model families do not automatically implement five distinct validated constructs. Tone, pacing, talk-ratio and verified commercial impact remain unavailable without supported measurements.

## Rollout order and remaining acceptance

Apply the eight migrations to an isolated Supabase test project before deploying the changed `coaching-ask`, `coaching-report`, `coaching-scheduled-reports`, `team-invite` and `coaching-data-controls` functions or enabling the new live UI. Legacy membership-based invitation verification and scoped Ask history remain compatible when the additive invitation/action schema is absent; permission/network failures never trigger that compatibility path. Preserve existing scheduler credentials and delivery-channel configuration. Migration replay and edge checks are automated locally; this work does not run production migrations or manually deploy services.

Then exercise manager and representative accounts through invitation acceptance, consented upload, provider playback, source deep links, reviewed objective/knowledge/Ask writes, DST schedule delivery and exports. No isolated authenticated test project was supplied during this implementation, so those remote acceptance checks are not represented as complete.

Exact Figma assets, all 202 variant/overlay compositions, approved theme details, per-state visual/accessibility acceptance, branded server PDF/email artifacts, pilot outcome validation and organization retention decisions remain separate acceptance work. The live implementation exposes source-backed capability and honest unavailable states while those dependencies remain unresolved.

## Checks performed

- TypeScript: passes.
- ESLint: zero errors; ten existing React-refresh warnings outside the changed implementation.
- Application tests: 682 passing across 89 files, including real PostgreSQL-compatible migration/RLS/lifecycle tests using PGlite and production authorization helper definitions.
- CRM worker tests: nine passing.
- Production build: passes.
- Deno check: all five changed edge entry points pass.
- Stored publication component tests verify identical narrative/source identity across reader, email preview and print; malformed snapshots return unavailable.

PGlite tests do not replace a full deployed Supabase/PostgREST/auth/provider acceptance run. Original frontend browser screenshots and QA totals were not relabeled as verification of these new live integrations.
