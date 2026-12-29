import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { coachingWrite } from "@/lib/bylda-v2/development-service";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Modal, Notice, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { IntelligenceNav } from "../Intelligence";
import { PlaybooksPanel } from "@/components/app/coaching/PlaybooksPanel";
import { playbooksQuery } from "@/lib/queries";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type Knowledge = {
  id: string;
  title: string;
  guidance: string;
  version: number;
  currentVersion: number;
  status: string;
  visibility: string;
  evidenceIds: string[];
  limitations: string[];
  canEdit: boolean;
  canReview: boolean;
  history: Array<{
    version: number;
    title: string;
    guidance: string;
    status: string;
    changeNote: string;
    createdAt: string;
  }>;
};
export function LiveKnowledgeLibrary() {
  const { service, location } = useWorkspace(),
    c = service.context!;
  const [tab, setTab] = useState("Library"),
    [create, setCreate] = useState(location.view === "create"),
    [selected, setSelected] = useState(location.id ?? ""),
    [collection, setCollection] = useState("All guidance");
  const q = useInfiniteQuery({
    queryKey: ["v2-knowledge", c.organizationId],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<Knowledge[]> => {
      const { data, error } = await db
        .rpc("list_coaching_knowledge", { p_org: c.organizationId, p_offset: pageParam })
        .abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Library unavailable.");
      return data;
    },
    getNextPageParam: (p, pages) => (p.length === 50 ? pages.length * 50 : undefined),
  });
  const objects = q.data?.pages.flat() ?? [];
  const collections = [
    { name: "All guidance", entries: objects },
    { name: "Needs review", entries: objects.filter((item) => item.status === "submitted") },
    { name: "Reviewed guidance", entries: objects.filter((item) => item.status === "reviewed") },
  ];
  const visible = (collections.find(({ name }) => name === collection) ?? collections[0]).entries;
  const current = visible.find((x) => x.id === selected) ?? visible[0];
  return (
    <>
      <IntelligenceNav />
      <h1 className="sr-only">Knowledge</h1>
      <div className="b2-toolbar b2-guidance-tools">
        <Tabs
          label="Knowledge type"
          items={["Library", "Playbooks"]}
          value={tab}
          onChange={setTab}
        />
        {tab === "Library" && (
          <Action primary onClick={() => setCreate(true)}>
            Draft guidance
          </Action>
        )}
      </div>
      {tab === "Playbooks" ? (
        <ExistingPlaybooks />
      ) : (
        <>
          <Notice>Results can vary. Private calls stay private.</Notice>
          <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
            {!objects.length ? (
              <Empty title="No shared guidance yet" />
            ) : (
              <div className="b2-intelligence-layout b2-knowledge-collections">
                <nav aria-label="Knowledge collections">
                  <h2>Collections</h2>
                  {collections.map(({ name, entries }) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={collection === name}
                      onClick={() => setCollection(name)}
                    >
                      {name}
                      <span className="b2-count">{q.hasNextPage ? "" : entries.length}</span>
                    </button>
                  ))}
                </nav>
                <section className="min-w-0">
                  <h2>{collection}</h2>
                  {visible.length ? (
                    <div className="b2-table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Knowledge</th>
                            <th>Maturity</th>
                            <th>Evidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map((k) => (
                            <tr key={k.id} aria-selected={current?.id === k.id}>
                              <th>
                                <button
                                  className="b2-text-button"
                                  onClick={() => setSelected(k.id)}
                                >
                                  {k.title}
                                </button>
                              </th>
                              <td>{k.status.replaceAll("_", " ")}</td>
                              <td className="b2-count">{k.evidenceIds.length} linked exchanges</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="b2-meta">
                      No objects in this collection among the loaded results.
                    </p>
                  )}
                </section>
                {current && (
                  <aside className="b2-inspector" aria-label="Selected knowledge">
                    <p className="b2-meta">SELECTED KNOWLEDGE</p>
                    <KnowledgeCard key={`${current.id}:${current.version}`} knowledge={current} />
                  </aside>
                )}
              </div>
            )}
            {q.hasNextPage && (
              <Action onClick={() => void q.fetchNextPage()}>Load more knowledge</Action>
            )}
          </QueryState>
        </>
      )}
      <Modal
        title="Create knowledge draft"
        description="Save a personal candidate. Organization review is a separate action and does not immediately publish it."
        open={create}
        onClose={() => setCreate(false)}
      >
        <KnowledgeEditor
          sourceId={location.view === "create" ? location.id : undefined}
          onSaved={() => {
            setCreate(false);
            void q.refetch();
          }}
        />
      </Modal>
    </>
  );
}
function ExistingPlaybooks() {
  const { service } = useWorkspace(),
    c = service.context!;
  const q = useQuery(playbooksQuery(c.organizationId));
  return (
    <>
      <Notice>
        {!c.manager && "Read-only. "}These playbooks define how calls are evaluated. Guidance is
        reviewed separately.
      </Notice>
      {c.manager ? (
        <PlaybooksPanel />
      ) : (
        <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
          {q.data?.map((p) => (
            <article className="b2-card" key={p.id}>
              <h2>
                {p.name} · version {p.current?.version ?? "unavailable"}
              </h2>
              <p className="whitespace-pre-wrap">{p.current?.content ?? "No current guidance"}</p>
            </article>
          ))}
        </QueryState>
      )}
    </>
  );
}
function KnowledgeCard({ knowledge: k }: { knowledge: Knowledge }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const [edit, setEdit] = useState(false),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const keys = useRef(new Map<string, string>());
  async function decide(intent: string) {
    const key = keys.current.get(intent) ?? crypto.randomUUID();
    keys.current.set(intent, key);
    setBusy(true);
    setError("");
    try {
      await coachingWrite(
        "save_coaching_knowledge",
        {
          p_org: c.organizationId,
          p_id: k.id,
          p_version: k.currentVersion,
          p_intent: intent,
          p_input: { changeNote: note },
          p_key: key,
        },
        c.organizationId,
        key,
      );
      await qc.invalidateQueries({ queryKey: ["v2-knowledge", c.organizationId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Knowledge review could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="b2-card">
      <p className="b2-meta">
        {k.status.replaceAll("_", " ")} · {k.visibility} · v{k.version}
      </p>
      <h2>{k.title}</h2>
      <p className="whitespace-pre-wrap">{k.guidance}</p>
      {k.limitations.map((x, i) => (
        <Notice key={i} tone="warning">
          {x}
        </Notice>
      ))}
      {k.evidenceIds.length > 0 && <KnowledgeSources ids={k.evidenceIds} />}
      <div className="b2-actions">
        {k.canEdit && k.status !== "submitted" && (
          <Action onClick={() => setEdit(true)}>Create next draft revision</Action>
        )}
        {k.canEdit && ["draft", "changes_requested", "rejected"].includes(k.status) && (
          <Action disabled={busy} onClick={() => void decide("submit")}>
            Submit for organization review
          </Action>
        )}
      </div>
      {k.canReview && (
        <>
          <Field label="Review explanation">
            <textarea maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {["approve", "request_changes", "reject"].map((intent) => (
            <Action
              key={intent}
              disabled={busy || !note.trim()}
              onClick={() => void decide(intent)}
            >
              {intent === "approve"
                ? "Approve reviewed guidance"
                : intent === "request_changes"
                  ? "Request changes"
                  : "Reject candidate"}
            </Action>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Immutable revision history</summary>
        {k.history.map((v) => (
          <section key={v.version}>
            <h3>
              Version {v.version} · {v.status}
            </h3>
            <p>{v.title}</p>
            <p className="whitespace-pre-wrap">{v.guidance}</p>
            <p>{v.changeNote}</p>
            <p>{v.createdAt}</p>
          </section>
        ))}
      </details>
      <Modal
        title="Create candidate revision"
        description="An edit creates a new draft. The prior reviewed version stays published until a later approval."
        open={edit}
        onClose={() => setEdit(false)}
      >
        <KnowledgeEditor
          previous={k}
          onSaved={() => {
            setEdit(false);
            void qc.invalidateQueries({ queryKey: ["v2-knowledge", c.organizationId] });
          }}
        />
      </Modal>
    </article>
  );
}
function KnowledgeEditor({
  previous,
  sourceId,
  onSaved,
}: {
  previous?: Knowledge;
  sourceId?: string;
  onSaved: () => void;
}) {
  const { service } = useWorkspace(),
    c = service.context!;
  const [title, setTitle] = useState(previous?.title ?? ""),
    [guidance, setGuidance] = useState(previous?.guidance ?? ""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const action = useRef({ id: previous?.id ?? crypto.randomUUID(), key: crypto.randomUUID() });
  const evidence = previous?.evidenceIds ?? (sourceId ? [sourceId] : []);
  async function save() {
    setBusy(true);
    setError("");
    try {
      await coachingWrite(
        "save_coaching_knowledge",
        {
          p_org: c.organizationId,
          p_id: action.current.id,
          p_version: previous?.currentVersion ?? 0,
          p_intent: "save",
          p_input: {
            title,
            guidance,
            changeNote: note,
            visibility: previous?.visibility ?? "personal",
            evidenceIds: evidence,
          },
          p_key: action.current.key,
        },
        c.organizationId,
        action.current.key,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Draft could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Field label="Title">
        <input maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Proposed guidance">
        <textarea
          maxLength={12000}
          value={guidance}
          onChange={(e) => setGuidance(e.target.value)}
        />
      </Field>
      <Field label="Change note">
        <textarea maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {evidence.length > 0 ? (
        <KnowledgeSources ids={evidence} />
      ) : (
        <Notice>
          This is authored guidance without a linked evidence source. Saving it does not establish
          an observed pattern or efficacy.
        </Notice>
      )}
      <Action disabled={busy || !title.trim() || !guidance.trim()} onClick={() => void save()}>
        {busy ? "Saving…" : "Save candidate revision"}
      </Action>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function KnowledgeSources({ ids }: { ids: string[] }) {
  const { service, go } = useWorkspace(),
    c = service.context!;
  const q = useQuery({
    queryKey: ["v2-knowledge-sources", c.organizationId, ids],
    queryFn: async ({
      signal,
    }): Promise<
      Array<{
        id: string;
        call_id: string;
        run_id: string;
        assessment: { interpretation?: string };
        evidence: { rep?: Array<{ turn_id: number }> };
      }>
    > => {
      const rows = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await db
          .from("coaching_behavior_events")
          .select("id,call_id,run_id,assessment,evidence")
          .eq("organization_id", c.organizationId)
          .in("id", ids.slice(i, i + 100))
          .abortSignal(signal);
        if (error) throw error;
        rows.push(...data);
      }
      return rows;
    },
  });
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      {q.data?.map((e) => (
        <p key={e.id}>
          <button
            className="b2-link"
            onClick={() =>
              go(
                "call",
                e.evidence.rep?.[0] ? `source:${e.run_id}:${e.evidence.rep[0].turn_id}` : undefined,
                e.call_id,
              )
            }
          >
            {e.assessment.interpretation ?? "Inspect retained evidence"}
          </button>
        </p>
      ))}
      {q.data && q.data.length !== ids.length && (
        <Notice tone="warning">One or more original sources are unavailable.</Notice>
      )}
    </QueryState>
  );
}
