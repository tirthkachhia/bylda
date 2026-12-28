import { assignedPlaybook } from "../_shared/coaching/assigned-playbook.ts";
import { methodsRevision } from "../_shared/coaching/sales-methods.ts";
import { progressiveRevision } from "../_shared/coaching/progressive-coach.ts";
import { buildSalesOntology } from "../_shared/coaching/sales-ontology.ts";
import type { StageReview } from "../_shared/coaching/conversation-review.ts";
import {
  jointEnabled,
  defaultOffer,
  coachingKey,
  evidenceEnabled,
  progressiveEnabled,
  terraEnabled,
  terraOffer,
  currentPacket,
  localWriterTest,
} from "../_shared/coaching/terra-route.ts";
import { jointCoachRevision } from "../_shared/coaching/joint-coach.ts";
import { evidenceRevision } from "../_shared/coaching/terra-evidence.ts";
import { terraRevision } from "../_shared/coaching/terra-first.ts";
import { groundedCoach, groundedRevision, type Hint } from "../_shared/coaching/grounded-coach.ts";
import { pilotEnabled, pilotModel } from "../_shared/pal/coaching-responses.ts";
import {
  buyerBrief,
  buyerPractice,
  buyerPracticeRevision,
} from "../_shared/coaching/buyer-practice.ts";
import {
  conversationMoments,
  momentRevision,
  renderStages,
  reviewMoment,
  stageIds,
  type Moment,
  type StageId,
  type SkipReason,
  type ReviewFailure,
} from "../_shared/coaching/conversation-review.ts";
import type { PALCallOptions } from "../_shared/pal/types.ts";
import {
  callCorrection,
  correctionCandidates,
  correctionRevision,
  type Correction,
} from "../_shared/coaching/call-correction.ts";
import { sourceTurns } from "../_shared/coaching/behavior-intelligence.ts";
import { turnsFromSegments } from "../_shared/coaching/segment-provenance.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { coachingCors, coachingJson as json } from "../_shared/coaching/admin-access.ts";
import { isAskUuid } from "../_shared/coaching/ask-context.ts";
import { previewContext } from "../_shared/coaching/practice-preview.ts";
import { isScriptRating } from "../_shared/coaching/script-feedback.ts";
import { loadSalesContext } from "../_shared/coaching/load-sales-context.ts";
import {
  generatePractice,
  practiceRevision,
  practiceTurns,
} from "../_shared/coaching/next-call-practice.ts";
import { logAnalysisCost } from "../_shared/coaching/analysis-cost.ts";
import { CLAUDE_MODEL, CLAUDE_HAIKU_MODEL } from "../_shared/config.ts";
import { callPAL } from "../_shared/pal/index.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: coachingCors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const input = await req.json().catch(() => null);
  if (
    (input?.kind !== undefined && !["correction", "conversation"].includes(input.kind)) ||
    (input?.kind === "conversation" &&
      (input.action === "generate" || input.stage !== undefined) &&
      !stageIds.includes(input.stage)) ||
    !isAskUuid(input?.call_id) ||
    !isAskUuid(input?.run_id) ||
    !["read", "generate", "preview", "rate"].includes(input?.action) ||
    (input?.action === "rate" &&
      (input.kind !== undefined || !isScriptRating(input.useful, input.reason))) ||
    (input?.action === "preview" && input.kind === "correction")
  )
    return json({ error: "Select a reviewed call." }, 400);
  const conversation = input.kind === "conversation";
  const correction = input.kind === "correction" || conversation;
  const url = Deno.env.get("SUPABASE_URL"),
    anon = Deno.env.get("SUPABASE_ANON_KEY"),
    key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !key) return json({ error: "Practice is unavailable." }, 503);
  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Please sign in." }, 401);
  const client = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const db = createClient(url, key);
  const cache = () => db.from("coaching_next_call_practice");
  let lease: string | undefined;
  try {
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (!user || error) return json({ error: "Please sign in." }, 401);
    const unavailable = () => json({ state: "unavailable" });
    const current = async () => {
      // Use the viewer's RLS context, even for a cached result.
      const { data: run, error: readError } = await client
        .from("coaching_canonical_runs")
        .select("id,organization_id,rep_id,transcript_id,source_snapshot,coverage")
        .eq("call_id", input.call_id)
        .order("completed_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (readError) throw readError;
      if (!run || run.id !== input.run_id || !run.coverage?.complete) return null;
      const org = run.organization_id;
      const [access, manager, call, transcript] = await Promise.all([
        client.rpc("coaching_can_view_call", { org, target: input.call_id }),
        client.rpc("coaching_is_manager", { org }),
        client
          .from("calls")
          .select("rep_id")
          .eq("id", input.call_id)
          .eq("organization_id", org)
          .maybeSingle(),
        db
          .from("call_transcripts")
          .select("id,transcript_text,structured_turns,speaker_segments")
          .eq("call_id", input.call_id)
          .eq("organization_id", org)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      const src = run.source_snapshot,
        t = transcript.data;
      if (
        !access.data ||
        !call.data ||
        call.data.rep_id !== run.rep_id ||
        !t ||
        t.id !== run.transcript_id ||
        t.transcript_text !== src.transcript_text ||
        JSON.stringify(t.structured_turns) !== JSON.stringify(src.structured_turns)
      )
        return null;
      const live = sourceTurns(
        t.structured_turns?.length ? t.structured_turns : turnsFromSegments(t.speaker_segments),
        t.transcript_text,
      );
      if (
        !Array.isArray(src.resolved_turns) ||
        live.length !== src.resolved_turns.length ||
        live.some((turn, index) => {
          const old = src.resolved_turns[index];
          return (
            !old ||
            old.turn_id !== turn.turn_id ||
            old.speaker !== turn.speaker ||
            old.text !== turn.text ||
            old.start_s !== turn.start_s ||
            old.end_s !== turn.end_s
          );
        })
      )
        return null;
      const saved = await loadSalesContext(db, org);
      const assigned =
        saved?.context.enabled !== false && (src.methods_revision || (saved && correction))
          ? await assignedPlaybook(db, org, run.rep_id, correction)
          : null;
      if (
        !correction &&
        src.methods_revision &&
        (src.methods_revision !== methodsRevision ||
          src.assigned_version !== (assigned?.id ?? null))
      )
        return null;
      const sales =
        assigned?.text && saved
          ? {
              ...saved,
              context: {
                ...saved.context,
                playbook: [assigned.text, saved.context.playbook].join("\n\n"),
              },
            }
          : saved;
      const sharedRead =
        ["read", "rate"].includes(input.action) &&
        !correction &&
        evidenceEnabled(org) &&
        [jointCoachRevision, evidenceRevision].includes(src.review_protocol);
      if (
        !sales &&
        !sharedRead &&
        (!manager.data || input.action === "generate" || (correction && !conversation))
      )
        return null;
      const fast = terraEnabled(org);
      const fullContext =
        !correction &&
        (!sales || sales.context.enabled) &&
        (fast ||
          (pilotEnabled(org, Deno.env.get("BYLDA_COACHING_PILOT_ORG")) &&
            pilotEnabled(org, Deno.env.get("BYLDA_COACHING_CONTEXT_ORG"))));
      let hints: Hint[] | null = null;
      if (fullContext) {
        const rows = await client
          .from("coaching_canonical_observations")
          .select("anchor,behavior_key,observed,coaching_canonical_disputes(status)")
          .eq("run_id", run.id)
          .eq("organization_id", org)
          .order("anchor")
          .order("behavior_key")
          .limit(1000);
        if (
          rows.error ||
          rows.data.length >= 1000 ||
          rows.data.some((row) =>
            row.coaching_canonical_disputes.some((d) => d.status !== "upheld"),
          )
        )
          return null;
        hints = rows.data.map(({ anchor, behavior_key, observed }) => ({
          anchor,
          behavior_key,
          observed,
        }));
      }
      const reasons: Partial<Record<StageId, SkipReason>> = {};
      let moments = new Map<StageId, Moment>();
      let candidate: ReturnType<typeof correctionCandidates>[number] | undefined;
      if (correction && (sales || input.action === "preview")) {
        // Recheck the exact evidence and disputes, even on a cached read.
        const observations = await client
          .from("coaching_canonical_observations")
          .select("anchor,behavior_key,observed,evidence,coaching_canonical_disputes(status)")
          .eq("run_id", run.id)
          .eq("organization_id", org)
          .limit(1000);
        if (observations.error || observations.data.length >= 1000) return null;
        if (conversation) moments = conversationMoments(live, observations.data, reasons);
        else candidate = correctionCandidates(live, observations.data)[0];
      }
      return {
        run,
        fast,
        org,
        sales,
        assignedId: assigned?.id,
        canGenerate: manager.data === true,
        source: live,
        hints,
        candidate,
        moments,
        reasons,
      };
    };
    const info = await current();
    if (!info) return unavailable();
    const { fast } = info;
    const checkedStages = (stages: StageReview[]): StageReview[] => {
      if (!fast) return stages;
      const graph = buildSalesOntology(info.source, [], null, stages);
      const approved = new Set(
        graph.findings.filter((f) => f.layer === "stage").map((f) => f.concept),
      );
      return stages.map((stage) =>
        stage.state === "available" && !approved.has(stage.id)
          ? { id: stage.id, label: stage.label, state: "withheld", reason: "changed" }
          : stage,
      );
    };
    const src = info.run.source_snapshot;
    const full = evidenceEnabled(info.org);
    const expected =
      jointEnabled(info.org) && src.review_protocol !== evidenceRevision
        ? jointCoachRevision
        : evidenceRevision;
    if (
      !correction &&
      input.action !== "preview" &&
      String(src.review_protocol).includes("-terra-evidence-") &&
      (!full || src.review_protocol !== expected)
    )
      return unavailable();
    // A cached progressive run is either reusable or stale. A read of an old
    // revision must not silently start generation via a legacy fallback.
    if (
      !correction &&
      input.action !== "preview" &&
      typeof src.review_protocol === "string" &&
      src.review_protocol.includes("-progressive-") &&
      (src.review_protocol !== progressiveRevision || !progressiveEnabled(info.org))
    )
      return unavailable();
    if (
      fast &&
      !correction &&
      (src.review_protocol === expected ||
        src.review_protocol === terraRevision ||
        (src.review_protocol === progressiveRevision && progressiveEnabled(info.org))) &&
      input.action !== "preview"
    ) {
      const context = await terraOffer(
        info.sales,
        defaultOffer(info.org),
        full ? expected : terraRevision,
      );
      if (
        !context ||
        info.hints === null ||
        context.key !== src.terra_context ||
        (input.action === "generate" &&
          (!info.canGenerate || input.version !== info.sales?.version))
      )
        return unavailable();
      const job = await client
        .from("coaching_canonical_jobs")
        .select("results")
        .eq("organization_id", info.org)
        .eq("call_id", input.call_id)
        .eq("run_id", info.run.id)
        .eq("status", "completed")
        .maybeSingle();
      if (job.error || !job.data) return unavailable();
      const packet = currentPacket(
        job.data.results,
        info.source,
        src.review_protocol,
        src.practice_writer === "local-test-v1" && localWriterTest(info.org),
      );
      if (!packet) return unavailable();
      if (packet.practice && input.action === "rate") {
        const { data: saved, error } = await db
          .from("coaching_script_ratings")
          .upsert(
            {
              run_id: info.run.id,
              user_id: user.id,
              useful: input.useful,
              ...(input.useful
                ? { reason: null }
                : input.reason === undefined
                  ? {}
                  : { reason: input.reason }),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "run_id,user_id" },
          )
          .select("useful,reason")
          .single();
        return error || !saved
          ? json({ error: "Rating could not be saved." }, 503)
          : json({ state: "rated", useful: saved.useful, reason: saved.reason });
      }
      if (input.action === "rate") return unavailable();
      const rating = packet.practice
        ? await db
            .from("coaching_script_ratings")
            .select("useful,reason")
            .eq("run_id", info.run.id)
            .eq("user_id", user.id)
            .maybeSingle()
        : null;
      return json({
        ...packet,
        version: info.sales?.version,
        useful: rating?.data?.useful,
        reason: rating?.data?.reason,
      });
    }
    if (input.action === "rate") return unavailable();
    const pilot =
      !correction &&
      (!info.sales || info.sales.context.enabled) &&
      (fast || pilotEnabled(info.org, Deno.env.get("BYLDA_COACHING_PILOT_ORG"))) &&
      (info.hints !== null || buyerBrief(info.source).length > 0);
    if (!correction && !pilot && !practiceTurns(info.source).length) return unavailable();
    const providerKey = fast || pilot ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
    const { run, org, sales, canGenerate, source } = info;
    if (!sales) {
      if (conversation && input.action === "read")
        return json({ state: "setup", canGenerate: true });
      if (input.action === "read") return json({ state: "preview", canGenerate: true });
      const draft = previewContext(input.offer);
      if (!draft) return json({ error: "Use a short product or service name." }, 400);
      const apiKey = providerKey === "OPENAI_API_KEY" ? coachingKey() : Deno.env.get(providerKey);
      if (!apiKey) return json({ error: "Practice is unavailable." }, 503);
      const models: string[] = [];
      let reason: string | undefined;
      const previewAsk = async (options: PALCallOptions) => {
        const response = await callPAL(
          fast
            ? { ...options, model: pilotModel, meter: { stage: "practice", call: input.call_id } }
            : options,
          {
            [providerKey]: apiKey,
          },
        );
        models.push(response.model);
        logAnalysisCost(
          input.call_id,
          conversation ? "stage-preview" : "practice-preview",
          response,
        );
        return response;
      };
      if (conversation) {
        const moment = info.moments.get(input.stage);
        if (input.stage && !moment) return unavailable();
        let failure: ReviewFailure | undefined;
        const correction = moment
          ? await reviewMoment(
              moment,
              draft,
              previewAsk,
              CLAUDE_HAIKU_MODEL,
              CLAUDE_MODEL,
              (cause) => {
                failure = cause;
              },
            )
          : undefined;
        if (moment) {
          const after = await current();
          if (
            !after?.canGenerate ||
            after.sales ||
            JSON.stringify([...after.moments]) !== JSON.stringify([...info.moments])
          )
            return json({ error: "The review or team profile changed. Refresh this call." }, 409);
        }
        const stages = renderStages(
          info.moments,
          moment
            ? [
                {
                  revision: momentRevision(moment),
                  version: 0,
                  started_at: new Date().toISOString(),
                  result: {
                    state: correction ? "available" : "withheld",
                    correction: correction ?? undefined,
                    reason: failure,
                  },
                },
              ]
            : [],
          0,
          true,
          Date.now(),
          info.reasons,
        );
        return json({
          state: "available",
          preview: true,
          canGenerate: true,
          stages: checkedStages(stages),
          models,
        });
      }
      const review = info.hints
        ? await groundedCoach(source, draft, info.hints, previewAsk, pilotModel)
        : null;
      const practice = info.hints
        ? (review?.practice ?? null)
        : pilot
          ? await buyerPractice(source, draft, previewAsk, pilotModel, pilotModel, (code) => {
              reason = code;
            })
          : await generatePractice(
              source,
              draft,
              previewAsk,
              CLAUDE_HAIKU_MODEL,
              "claude-opus-4-7",
              (cause) => {
                reason = cause;
              },
              CLAUDE_MODEL,
            );
      const after = await current();
      if (
        !after?.canGenerate ||
        after.sales ||
        JSON.stringify(after.hints) !== JSON.stringify(info.hints)
      )
        return json({ error: "Access or the team profile changed. Refresh this call." }, 409);
      return json({
        state: practice ? "available" : "withheld",
        preview: true,
        reason,
        finding: practice ? undefined : review?.finding,
        practice,
        models,
      });
    }
    if (input.action === "preview")
      return json({ error: "Refresh to use your saved team profile." }, 409);
    const revisionFor = (key: string) => (info.assignedId ? key + "@" + info.assignedId : key);
    const snapshot = async () => {
      const revisions = [...info.moments.values()].map(momentRevision).map(revisionFor);
      const meta = { state: "available", version: sales.version, canGenerate };
      if (!revisions.length)
        return json({
          ...meta,
          stages: canGenerate
            ? renderStages(info.moments, [], sales.version, canGenerate, Date.now(), info.reasons)
            : [],
        });
      const rows = () =>
        cache()
          .select("revision,version,result,started_at")
          .eq("organization_id", org)
          .eq("run_id", run.id)
          .in("revision", revisions);
      const active = await rows().eq("version", sales.version);
      if (active.error) throw active.error;
      const prior =
        canGenerate && active.data.some((e) => e.result?.state === "available")
          ? await rows()
              .lt("version", sales.version)
              .eq("result->>state", "available")
              .order("version", { ascending: false })
              .limit(60)
          : null;
      if (prior?.error) throw prior.error;
      const stages = renderStages(
        info.moments,
        [...active.data, ...(prior?.data ?? [])].map((row) => ({
          ...row,
          revision: row.revision.split("@")[0],
        })),
        sales.version,
        canGenerate,
        Date.now(),
        info.reasons,
      );
      return json({
        ...meta,
        stages: canGenerate
          ? checkedStages(stages)
          : checkedStages(stages).filter((s) => s.state === "available"),
      });
    };
    const moment = conversation ? info.moments.get(input.stage) : undefined;
    if (conversation) {
      if (input.action === "read") return await snapshot();
      if (!canGenerate) return json({ error: "Manager access required." }, 403);
      if (input.version !== sales.version || !moment)
        return json({ error: "Refresh this call before reviewing." }, 409);
    }
    const match = {
      run_id: run.id,
      organization_id: org,
      version: sales.version,
      revision: moment
        ? revisionFor(momentRevision(moment))
        : correction
          ? revisionFor(correctionRevision)
          : info.hints
            ? groundedRevision
            : pilot
              ? buyerPracticeRevision
              : practiceRevision,
    };
    const send = async (state: string, result?: unknown, finding?: unknown) => {
      if (conversation) return snapshot();
      const meta = { state, version: sales.version, canGenerate };
      if (!correction) return json({ ...meta, practice: result, finding });
      const item = result as Correction | undefined;
      if (!item) return json(meta);
      if (item.rep !== info.candidate?.rep.turn_id || item.buyer !== info.candidate.buyer.turn_id)
        return unavailable();
      // Only managers can compare earlier wording. Never expose old playbooks.
      let previous;
      if (canGenerate) {
        const { data } = await cache()
          .select("version,result")
          .match({
            organization_id: org,
            run_id: run.id,
            revision: revisionFor(correctionRevision),
          })
          .lt("version", sales.version)
          .eq("result->>state", "available")
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle();
        const prior = data?.result?.correction;
        if (prior?.rep === item.rep && prior.buyer === item.buyer && prior.mistake === item.mistake)
          previous = { version: data!.version, line: prior.line };
      }
      return json({ ...meta, correction: item, previous });
    };
    if (!conversation && correction && !info.candidate) return await send("no_match");
    const { data: entry, error: lookup } = await cache()
      .select("result,started_at,token")
      .match(match)
      .maybeSingle();
    if (lookup) throw lookup;
    if (entry?.result)
      return await send(
        entry.result.state,
        correction ? entry.result.correction : entry.result.practice,
        entry.result.finding,
      );
    if (entry && Date.parse(entry.started_at) > Date.now() - 90000) return await send("generating");
    if (input.action === "read") return await send("ready");
    if (!canGenerate) return json({ error: "Manager access required." }, 403);
    if (input.version !== sales.version)
      return json({ error: "The team profile changed. Refresh this review." }, 409);
    const apiKey = providerKey === "OPENAI_API_KEY" ? coachingKey() : Deno.env.get(providerKey);
    if (!apiKey) return json({ error: "Practice is unavailable." }, 503);
    if (entry) await cache().delete().match(match).eq("token", entry.token).is("result", null);
    const token = crypto.randomUUID();
    const { error: claim } = await cache().insert({ ...match, token });
    if (claim?.code === "23505") return await send("generating");
    if (claim) throw claim;
    lease = token;
    const ask = async (options: PALCallOptions) => {
      const response = await callPAL(
        fast
          ? { ...options, model: pilotModel, meter: { stage: "practice", call: input.call_id } }
          : options,
        {
          [providerKey]: apiKey,
        },
      );
      logAnalysisCost(
        input.call_id,
        moment ? "stage-" + moment.stage : correction ? "correction" : "practice",
        response,
      );
      return response;
    };
    const args = [sales, ask, CLAUDE_HAIKU_MODEL, CLAUDE_MODEL] as const;
    let reason: ReviewFailure | undefined;
    const review = info.hints
      ? await groundedCoach(source, sales, info.hints, ask, pilotModel)
      : null;
    const result = moment
      ? await reviewMoment(moment, ...args, (phase) => {
          reason = phase;
        })
      : info.candidate
        ? await callCorrection(info.candidate, ...args)
        : info.hints
          ? (review?.practice ?? null)
          : pilot
            ? await buyerPractice(source, sales, ask, pilotModel, pilotModel)
            : await generatePractice(
                source,
                sales,
                ask,
                CLAUDE_HAIKU_MODEL,
                "claude-opus-4-7",
                undefined,
                CLAUDE_MODEL,
              );
    const after = await current();
    if (
      !after?.canGenerate ||
      after.sales?.version !== sales.version ||
      after.assignedId !== info.assignedId ||
      JSON.stringify(after.hints) !== JSON.stringify(info.hints) ||
      after.candidate?.rep.turn_id !== info.candidate?.rep.turn_id ||
      (conversation && JSON.stringify([...after.moments]) !== JSON.stringify([...info.moments]))
    )
      return json({ error: "The review or team profile changed. Refresh this call." }, 409);
    const state = result ? "available" : "withheld";
    const finding = result ? undefined : review?.finding;
    const saved = await cache()
      .update({
        result: {
          state,
          finding,
          reason: result ? undefined : reason,
          [correction ? "correction" : "practice"]: result,
        },
      })
      .match(match)
      .eq("token", token)
      .select("run_id")
      .single();
    if (saved.error) throw saved.error;
    lease = undefined;
    return await send(state, result, finding);
  } catch (error) {
    if (error instanceof Error && error.message === "PAYMENT_REQUIRED") {
      console.error("coaching-practice: provider credit balance unavailable");
      return json(
        {
          code: "MODEL_UNAVAILABLE",
          error: "AI coaching is temporarily unavailable. Your assessment is saved.",
        },
        503,
      );
    }
    return json({ error: "Practice could not finish. Your assessment is saved." }, 503);
  } finally {
    if (lease) await cache().delete().eq("token", lease).is("result", null);
  }
});
