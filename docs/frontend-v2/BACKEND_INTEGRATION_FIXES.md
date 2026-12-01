# Backend integration corrections

This follow-up to the frontend handoff changes the existing backend and live adapter under the request to fix PR #11's integration issues. The original protected-file audit and verification manifest describe the earlier frontend-only commits, not this follow-up.

## Ask authorization and scope

- `coaching-ask` explicitly checks `coaching_session_verified` before evidence retrieval. An incomplete MFA challenge returns 403; verification-service failures return 503 instead of an insufficient-evidence answer.
- Personal scope resolves `reps.user_id` for the authenticated user and organization. A missing rep or a different requested personal rep returns 403, including for managers. Omitting `rep_id` cannot widen personal retrieval to the workspace.
- Explicit representative filters are validated and checked through `coaching_can_view_rep`. Contextual calls use `coaching_can_view_call`; unavailable calls/reports return a generic 404. All evidence reads still use the caller's RLS-bound client.
- Report retrieval applies the representative filter before selecting the most recent four reports. Report and analysis-run ordering now has an ID tie-breaker.
- Invalid scope IDs and malformed representative filters return 400 before retrieval. The authorized representative is used consistently for run filters and history keys.
- The V2 adapter preserves a linked manager's personal rep filter for questions and history. Personal Ask without that link fails explicitly. Cancelled Ask requests do not produce a displayed answer.

## Pipeline presentation

The live adapter recognizes `analysis_failed` and gives explicit running/failed stages precedence over retained insights. Old summaries are not presented as current findings while processing or after failure. A retained transcript remains available independently of analysis status. Legacy calls without a stage still use their saved insight; unrecognized stages remain unknown. Initial and subsequent call pages use the same mapping.

## Verification and release scope

Regression tests cover personal identity resolution, peer-scope rejection, MFA and access-service failures, malformed filters, client/history scope agreement, cancellation, and pipeline states with retained insights. The existing database tests continue to verify representative/team RLS and saved-history access.

Validation: 618 tests across 83 files pass; TypeScript, the production build and the Deno check of `coaching-ask` pass. Repository lint has zero errors and the same 10 existing React refresh warnings.

No migration, production database write or deployment is included. Releasing these corrections requires deploying the updated `coaching-ask` function and frontend together against the existing coaching migrations. Authenticated acceptance against a deployed workspace remains open.

The broader requirements in `BACKEND_REQUIREMENTS.md` and the supplied audit remain a backlog: this patch does not implement rollups, a new behavior taxonomy, opportunity detection, disputes, objectives, publication snapshots, monitors, or unconnected live writes. The PR should remain a draft.
