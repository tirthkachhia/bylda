# API contracts and compatibility

> Current backend/live integration: [HANDOFF_IMPLEMENTATION.md](HANDOFF_IMPLEMENTATION.md) records the subsequently authorized implementation, contracts, verification and remaining acceptance. The original frontend-only status below is historical.

**Repository-verified source interfaces are distinguished from proposed presentation contracts. Deployment and live service behavior were not tested. No endpoint or backend contract was created or changed.**

## Verified existing interfaces

| Existing interface | Source                                                                                                                       | Contract and use                                                                                                                                                                                                                                                           |
| --- | --- | --- |
| Call collection    | `src/lib/coaching/calls.ts:loadCoachingCallsPage`                                                                            | `({organizationId, repId, since}, offset = 0) -> {calls: CoachingCall[], total:number or null, nextOffset:number or null}`. Existing PostgREST hydration includes contacts, leads, reps, transcripts and insights. Fixed 50-row page; deterministic creation/id ordering. V2 requests successive returned offsets, preserves authorization scope and deduplicates call IDs. |
| Single call        | `src/lib/coaching/calls.ts:coachingCallQuery`                                                                                | Existing organization/call lookup with optional representative scope. Current call review and authenticated recording presentation remain available at `/app/crm/calls?callId=...`.                                                                                        |
| Access             | `src/lib/coaching/workspace-access.ts` and `src/lib/queries.ts:coachingManagerPermissionQuery`                               | Manager permission is server-backed. Representatives must have a linked representative ID. V2 rejects missing organization/member context before its calls or Ask adapter runs. Existing auth and MFA are unchanged.                                                       |
| Ask                | `src/lib/coaching/ask-workspace.ts:askWorkspace`                                                                             | `askWorkspace(orgId, question, QuestionScope, repId?, signal?, onText?)`. Calls existing `coaching-ask` through `invokeEdge`. Returns `{answer,citations,sources_searched}`. `QuestionScope.kind` supports workspace/calls/reports/call/report/personal, with optional ID. |
| Ask history        | same module, `askHistoryQuery`                                                                                               | Organization + user + scope + representative-scoped history. Source comments describe source-call/MFA policies. Connected to V2 live restoration; requires authenticated integration acceptance.                                                                                                             |
| SSE reader         | same module, `readWorkspaceAnswer`                                                                                           | Accepts `text/event-stream`; parses `data:` events, rejects incomplete frames/empty responses/errors and cancels reader. The current `askWorkspace` method returns the JSON response; V2 does not claim end-to-end token streaming.                                        |
| Behavioral events  | `src/lib/coaching/intelligence.ts:workspaceIntelligenceQuery`                                                                | Loads calls, latest analysis runs and event rows. Existing event families/eligibility/assessment versions need explicit mapping before rates populate V2.                                                                                                                  |
| Reports            | `src/components/app/coaching/use-saved-reports.ts`, `src/lib/coaching/report-views.ts`, `src/lib/queries.ts:repReportsQuery` | Existing organization/representative-filtered stored report snapshots and reader models. V2 does not invent a replacement reporting API.                                                                                                                                   |
| Coaching           | `src/lib/coaching/collaboration.ts`                                                                                          | Existing notes and assignment readers/writers. Assignment records must be reconciled with the proposed full development-object lifecycle; do not assume that no coaching backend exists.                                                                                   |
| Playbooks          | `src/lib/queries.ts:playbooksQuery`, `playbookVersionsQuery`, `savePlaybookVersion`                                          | Existing current and immutable version interfaces. Knowledge maturity/approval needs mapping/review.                                                                                                                                                                       |

Example existing call request (JavaScript client, **not a proposed URL**):

```ts
await loadCoachingCallsPage(
  {
    organizationId: authorizedOrgId,
    repId: authorizedManager ? null : linkedRepresentativeId,
    since: "2026-11-01T00:00:00Z",
  },
  0,
);
// { calls: [], total: 0, nextOffset: null }
```

Existing Ask request shape, as sent by the existing client:

```json
{
  "organization_id": "AUTHORIZED_ORG",
  "question": "What evidence supports this finding?",
  "scope": { "kind": "personal" },
  "rep_id": "AUTHORIZED_REP"
}
```

Response shape:

```json
{ "answer": "Insufficient comparable evidence.", "citations": [], "sources_searched": 0 }
```

`AskSource` is already defined in `supabase/functions/_shared/coaching/ask-evidence.ts`: ID, call ID, run ID, turn ID, speaker, text and optional source seconds. Do not strip source authorization or replace citations with demonstration references.

## Proposed frontend contract — requires Dearth's review

Authoritative declarations: `src/lib/bylda-v2/types.ts`. These are TypeScript adapter requirements; **no REST endpoint paths are proposed or asserted to exist**.

```ts
interface FrontendService {
  readonly mode: "demo" | "live";
  load(signal?: AbortSignal): Promise<WorkspaceData>;
  loadMoreCalls?(offset: number, signal?: AbortSignal): Promise<{conversations: Conversation[]; total: number | null; nextOffset: number | null}>;
  restoreConversation?(scope: string, signal?: AbortSignal): Promise<AskMessage[]>;
  checkAction(action: ActionConfirmation): Promise<ActionConfirmation>;
  ask(messages: AskMessage[], scope: string, signal?: AbortSignal): Promise<AskMessage>;
  saveObjective(
    objective: DevelopmentObjective,
    expectedVersion: number,
  ): Promise<WriteReceipt<DevelopmentObjective>>;
  execute(action: ActionConfirmation): Promise<WriteReceipt<ActionConfirmation>>;
}
```

The current workspace load is a coarse presentation boundary. Before production completion, split independent collections into existing TanStack Query adapters to preserve their pagination, caching and errors; do not fetch all customer evidence into a single response.

`Measurement = {observed, eligible, period:{start,end,label}, limitation?}`. Example:

```json
{
  "observed": 2,
  "eligible": 6,
  "period": { "start": "2026-10-31", "end": "2026-11-29", "label": "Last 30 days" },
  "limitation": "Small, uncontrolled observational sample"
}
```

Missing measurement is `null`, not `{observed:0,eligible:0}` rendered as 0%. Report snapshots need immutable ID, version, period, scope, authorized owner, created timestamp, finding chapters, evidence references and coverage limitations. Archive, email and print consume the same object.

### Filtering and pagination

Preserve the current call `repId` and `since` filters and row-offset pagination. V2's demonstration search/sort/density/selection run over loaded rows. The live UI shows loaded versus total rows and supports loading successive pages. Dearth should connect server search and complete filter options without changing this distinction. Representative search must never broaden to private peer data.

### Authentication and errors

Use the existing authenticated Supabase client and `invokeEdge`; do not add a demo token, guest session or second auth provider. Surface permission denied, expired session, unavailable recording, partial transcript, stale evidence and missing outcome separately. Aborted/failed live loads must not fall back to fixtures. Do not display protected source text before authorization completes.

### Jobs and streams

Source stages already include queued/transcribing/transcribed/failed and report running states. Bind displayed progress to returned stages. No synthetic timer should advance a production job. Retain cancellation and incomplete-response detection. A conversational retrieval API may need message/thread IDs and ordered structured snapshot events; verify the existing Ask history schema before adding anything.

### Action review, versions and idempotency

Proposed action fields: `id`, `kind`, `status`, `idempotencyKey`, `summary`, `version`. Statuses: review → executing → confirmed success, failed, or uncertain. Review must bind authorized participants, evidence, scope and object version. On network uncertainty query authoritative action status before retrying. Reuse the original idempotency key. Never mint a new key merely to retry a timed-out write.

The demo adapter tests review-before-execution, idempotent replay and stale-version rejection. It is in-memory and returns `persisted:false`. `live-service.ts` currently rejects unconnected writes. Its unavailable operation is **not proof the repository lacks that backend capability**.

## Continued adapter work

The live adapter preserves call/report IDs in `QuestionScope`, retains each returned citation's call/run/turn/speaker/text and nullable source time, and restores history through the existing organization/user/scope/representative reader. Source links open the existing secured review route. Live retrieval still sends the latest question through the existing API; full multi-message orchestration and token streaming are not claimed.

Call pagination uses returned offsets with stable-ID deduplication, cancellation and error recovery. Search and sorting operate on loaded rows, not an asserted complete server result. Recording URLs remain unavailable until the existing secured player is used. Unknown processing state remains unknown.

`ActionOutcomeError` distinguishes known rejected writes from uncertain outcomes. The demo status check reconciles the same action ID/idempotency key before retry. The live status/write methods reject as unconnected; production reconciliation remains a backend integration requirement.

### Demo-only administration and review state

`WorkspaceData.administration`, `reviewQueueExclusions`, and objectives marked `illustrativeReview` are isolated frontend specimens. They are not new backend tables, endpoints or authorization claims. Representative fixtures omit administration and separate manager review examples; live loading never substitutes them. Proposed member roles only affect the local specimen. Review-list exclusion leaves the conversation and its measurement evidence intact.
