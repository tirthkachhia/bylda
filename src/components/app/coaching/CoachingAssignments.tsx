import { AssignmentDelivery, DeliveryNotice } from "./AssignmentDelivery";
import { ArrowLeft, ChartNoAxesCombined, ClipboardCheck, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { useCoachingWorkspaceAccess } from "@/lib/coaching/workspace-access";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { callsSearchFromSource } from "@/lib/coaching/calls-search";
import { BehaviorManagerBrief } from "./BehaviorManagerBrief";
import { repsQuery, coachingManagerPermissionQuery } from "@/lib/queries";
import {
  coachingAssignmentsQuery,
  createCoachingAssignment,
  updateCoachingAssignment,
  type CoachingAssignment,
} from "@/lib/coaching/collaboration";

export function AssignmentForm({
  presetRepId,
  callId = null,
  runId = null,
  onSaved,
}: {
  presetRepId?: string;
  callId?: string | null;
  runId?: string | null;
  onSaved?: () => void;
}) {
  const { currentOrgId, user } = useAuth(),
    org = currentOrgId ?? "";
  const reps = useQuery(repsQuery(org)),
    permission = useQuery(coachingManagerPermissionQuery(org, user?.id ?? "")),
    qc = useQueryClient();
  const [repId, setRepId] = useState(presetRepId ?? ""),
    [focus, setFocus] = useState(""),
    [note, setNote] = useState(""),
    [date, setDate] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [saved, setSaved] = useState<CoachingAssignment>();
  const recipients = reps.data?.filter((r) => r.id === repId) ?? [];
  async function save() {
    setBusy(true);
    setError("");
    try {
      const assignment = await createCoachingAssignment({
        organization_id: org,
        rep_id: repId,
        call_id: callId,
        run_id: runId,
        focus,
        note,
        check_in_at: date,
      });
      setSaved(assignment);
      await qc.invalidateQueries({ queryKey: ["coaching-assignments", org] });
      setFocus("");
      setNote("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Assignment could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="figma-panel space-y-3" aria-label="Assign coaching">
      <h2>Assign coaching</h2>
      {permission.isPending ? (
        <p>Checking permission…</p>
      ) : !permission.data ? (
        <p>Only workspace managers can assign coaching.</p>
      ) : saved ? (
        <>
          <p role="status">Assigned in Bylda. No email sent.</p>
          <AssignmentDelivery
            people={recipients}
            view="assignments"
            id={saved.id}
            title={saved.focus}
            due={"Check-in · " + saved.check_in_at}
            note={saved.note}
          />
          <button
            type="button"
            className="figma-button"
            onClick={() => {
              setSaved(undefined);
              onSaved?.();
            }}
          >
            Done
          </button>
        </>
      ) : (
        <fieldset disabled={busy} className="space-y-3">
          <label className="figma-field">
            Rep
            <select
              value={repId}
              disabled={!!presetRepId}
              onChange={(e) => setRepId(e.target.value)}
            >
              <option value="">Choose a rep</option>
              {reps.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="figma-field">
            Focus behavior
            <input
              value={focus}
              maxLength={300}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="e.g. Clarify sensitive application questions"
            />
          </label>
          <label className="figma-field">
            Coaching note
            <textarea
              rows={3}
              value={note}
              maxLength={10000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label className="figma-field">
            Check-in date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {callId && (
            <p className="text-xs">
              This call{runId ? " and its retained analysis" : ""} will be attached as evidence.
            </p>
          )}
          <DeliveryNotice people={recipients} />
          <button
            className="figma-button page30-primary"
            type="button"
            disabled={busy || !repId || !focus.trim() || !date}
            onClick={() => void save()}
          >
            {busy ? "Saving…" : "Assign focus"}
          </button>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}

function AssignmentCard({
  row,
  name,
  manager,
  onChange,
  detailed = false,
}: {
  row: CoachingAssignment;
  name: string;
  manager: boolean;
  onChange: () => Promise<unknown>;
  detailed?: boolean;
}) {
  const { user } = useAuth();
  const reps = useQuery(repsQuery(row.organization_id));
  const delivery = manager && row.status === "active" && (
    <AssignmentDelivery
      people={reps.data?.filter((r) => r.id === row.rep_id) ?? []}
      view="assignments"
      id={row.id}
      title={row.focus}
      due={"Check-in · " + row.check_in_at}
      note={row.note}
    />
  );
  const practiceKey =
    detailed && !manager && user
      ? `bylda-practice:${user.id}:${row.organization_id}:${row.id}`
      : null;
  const [practice, setPractice] = useState<{ practiced: boolean; useful: boolean | null }>(() => {
    try {
      if (practiceKey) {
        const saved = JSON.parse(localStorage.getItem(practiceKey) ?? "null");
        if (saved)
          return {
            practiced: saved.practiced === true,
            useful: typeof saved.useful === "boolean" ? saved.useful : null,
          };
      }
    } catch {
      // The practice controls remain usable when browser storage is unavailable.
    }
    return { practiced: false, useful: null };
  });
  const [tab, setTab] = useState("Overview");
  const [note, setNote] = useState(row.check_in_note),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(status: CoachingAssignment["status"]) {
    setBusy(true);
    setError("");
    try {
      await updateCoachingAssignment(row, { status, check_in_note: note });
      await onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check-in could not save.");
    } finally {
      setBusy(false);
    }
  }
  function record(patch: Partial<typeof practice>) {
    if (!practiceKey) return;
    const next = { ...practice, ...patch };
    setPractice(next);
    try {
      localStorage.setItem(practiceKey, JSON.stringify(next));
      setError("");
    } catch {
      setError(
        "This browser could not save your practice. It is available until you leave this page.",
      );
    }
  }
  if (!detailed)
    return (
      <article className="page30-status-card">
        <div className="page30-section-header">
          <h3>
            {name} · {row.focus}
          </h3>
          <span className="page30-chip">{row.status}</span>
        </div>
        {row.note && <p>{row.note}</p>}
        {delivery}
        <footer>
          <span className="page30-muted">Check-in {row.check_in_at}</span>
          <Link className="figma-button" to="/app/coaching" search={{ assignment: row.id }}>
            Open coaching focus
          </Link>
        </footer>
      </article>
    );
  return (
    <article className="page30-glass page30-setup-panel space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="page30-label">Coaching · {name}</p>
          <h1>{row.focus}</h1>
        </div>
        <span className="text-xs">
          {row.status} · Check-in {row.check_in_at}
        </span>
      </div>
      <nav className="figma-tabs" aria-label="Coaching detail">
        {["Overview", "Evidence", "Progress", "Check-in"].map((item) => (
          <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </nav>
      {tab === "Overview" && (
        <section className="page30-status-card">
          <h2>{manager ? "Focus" : "Practice"}</h2>
          <p className="whitespace-pre-wrap">{row.note || row.focus}</p>
          <p className="page30-muted">Check-in {row.check_in_at}</p>
          {delivery}
          {!manager && (
            <div className="space-y-3">
              <p className="page30-muted">Practice and usefulness are saved on this device.</p>
              <div className="page30-home-actions">
                <span>{practice.practiced ? "Practice recorded" : "Practice unconfirmed"}</span>
                <button
                  className="figma-button"
                  type="button"
                  onClick={() => record({ practiced: !practice.practiced })}
                >
                  {practice.practiced ? "Undo practice" : "I tried this"}
                </button>
                {practice.useful != null ? (
                  <button
                    className="figma-button"
                    type="button"
                    onClick={() => record({ useful: null })}
                  >
                    Undo feedback
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span>Was this useful?</span>
                    <button
                      className="figma-button"
                      type="button"
                      onClick={() => record({ useful: true })}
                    >
                      Yes
                    </button>
                    <button
                      className="figma-button"
                      type="button"
                      onClick={() => record({ useful: false })}
                    >
                      No
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      {tab === "Evidence" && row.call_id && (
        <Link
          className="text-xs underline"
          to="/app/crm/calls"
          search={{
            callId: row.call_id,
            repId: row.rep_id,
            ...(row.run_id ? { runId: row.run_id } : {}),
          }}
        >
          Open source call
        </Link>
      )}
      {tab === "Evidence" && !row.call_id && <p>No source call is attached to this focus.</p>}
      {tab === "Progress" && (
        <section className="page30-status-card">
          <h2>Coaching progress</h2>
          {!manager && (
            <p>
              {practice.practiced
                ? "Practice recorded on this device."
                : "Practice has not been recorded on this device."}
            </p>
          )}
          <p className="page30-muted">
            Compare retained observations across calls when enough comparable evidence is available.
          </p>
          <Link
            className="figma-button"
            to="/app/coaching"
            search={{ view: "progress", assignment: row.id }}
          >
            Open progress
          </Link>
        </section>
      )}
      {tab === "Check-in" &&
        (manager ? (
          <>
            <label className="figma-field">
              Check-in notes
              <textarea
                value={note}
                maxLength={10000}
                rows={2}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className="figma-button"
                disabled={busy}
                onClick={() => void save(row.status)}
              >
                Save check-in
              </button>
              {row.status !== "completed" && (
                <button
                  className="figma-button"
                  disabled={busy}
                  onClick={() => void save("completed")}
                >
                  Mark as coached
                </button>
              )}
              {row.status === "completed" && (
                <button
                  className="figma-button"
                  disabled={busy}
                  onClick={() => void save("active")}
                >
                  Undo completion
                </button>
              )}
              {row.status === "active" && (
                <button
                  className="figma-button"
                  disabled={busy}
                  onClick={() => void save("cancelled")}
                >
                  Cancel assignment
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="whitespace-pre-wrap text-sm">
            {row.check_in_note || "No manager check-in is saved yet."}
          </p>
        ))}
      {error && (
        <p role="alert" className="text-red-700 text-sm">
          {error}
        </p>
      )}
    </article>
  );
}
export function CoachingAssignments({
  initialFilter = "active",
  embedded = false,
  assignmentId,
  progress = false,
}: {
  initialFilter?: "active" | "follow_up" | "completed";
  embedded?: boolean;
  assignmentId?: string;
  progress?: boolean;
}) {
  const { currentOrgId } = useAuth(),
    org = currentOrgId ?? "";
  const access = useCoachingWorkspaceAccess();
  const navigate = useNavigate();
  const q = useQuery({
      ...coachingAssignmentsQuery(org),
      // Keep the rep's read-only check-in current without replacing an open manager editor.
      refetchInterval: access.rep && !access.manager ? 30_000 : false,
      refetchIntervalInBackground: false,
      staleTime: 0,
    }),
    reps = useQuery(repsQuery(org));
  const [filter, setFilter] = useState(initialFilter),
    [form, setForm] = useState(false);
  const names = new Map(reps.data?.map((r) => [r.id, r.name]));
  const today = new Date().toLocaleDateString("en-CA");
  const scoped = (q.data ?? []).filter((row) => access.manager || row.rep_id === access.rep?.id);
  const selected = scoped.find((row) => row.id === assignmentId);
  const rows = scoped.filter((r) =>
    filter === "completed"
      ? r.status === "completed"
      : r.status === "active" && (filter !== "follow_up" || r.check_in_at <= today),
  );
  if (access.pending)
    return (
      <p role="status" className="page30-pending">
        Checking coaching access…
      </p>
    );
  if (access.error)
    return (
      <p role="alert">
        Coaching access could not load.{" "}
        <button className="underline" onClick={() => void access.retry()}>
          Retry
        </button>
      </p>
    );
  const targetRep = selected?.rep_id ?? access.rep?.id;
  if (progress)
    return (
      <section className="coaching-progress" data-design-screen="coaching-progress">
        <header className="coaching-heading">
          <h1>{access.manager ? "Rep coaching progress" : "My coaching progress"}</h1>
          <BackToCoaching id={selected?.id} />
        </header>
        {selected && (
          <p>
            {selected.focus} · {selected.status}
          </p>
        )}
        {targetRep ? (
          <BehaviorManagerBrief
            repId={targetRep}
            initialTab="Trends"
            onOpenCall={(callId, at) =>
              void navigate({
                to: "/app/crm/calls",
                search: { callId, repId: targetRep, at: at ?? undefined },
              })
            }
            onOpenSource={(source) =>
              navigate({ to: "/app/crm/calls", search: callsSearchFromSource(source) })
            }
          />
        ) : (
          <p>Select a coaching focus with a linked rep to review progress.</p>
        )}
      </section>
    );
  if (assignmentId && !q.isPending && !q.error)
    return (
      <section className="space-y-4" data-design-screen="coaching-detail">
        <BackToCoaching />
        {selected ? (
          <AssignmentCard
            key={access.manager ? selected.id + selected.updated_at : selected.id}
            row={selected}
            name={names.get(selected.rep_id) ?? "Rep"}
            manager={access.manager}
            detailed
            onChange={() => q.refetch()}
          />
        ) : (
          <p role="alert">This coaching focus is unavailable.</p>
        )}
      </section>
    );
  return (
    <section className="coaching-list" data-design-screen="coaching-list">
      <header className="coaching-heading">
        {!embedded && <h1>{access.manager ? "Coaching follow-up" : "My coaching"}</h1>}
        {access.manager ? (
          <button
            type="button"
            className="figma-button figma-button-primary"
            onClick={() => setForm(true)}
          >
            <Plus aria-hidden size={16} />
            Assign coaching
          </button>
        ) : access.rep ? (
          <Link className="figma-button" to="/app/coaching" search={{ view: "progress" }}>
            <ChartNoAxesCombined aria-hidden size={16} />
            View progress
          </Link>
        ) : null}
      </header>
      <Dialog open={form} onOpenChange={setForm}>
        <DialogContent
          className="page30-dialog max-h-[85dvh] overflow-auto"
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">Assign coaching</DialogTitle>
          <AssignmentForm onSaved={() => setForm(false)} />
        </DialogContent>
      </Dialog>
      <nav className="figma-tabs" aria-label="Coaching status">
        {(["active", "follow_up", "completed"] as const).map((t) => (
          <button type="button" key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
            {{ active: "Active", follow_up: "Follow-up", completed: "Completed" }[t]}
          </button>
        ))}
      </nav>
      {q.isPending ? (
        <p>Loading assignments…</p>
      ) : q.error ? (
        <p role="alert">
          Assignments could not load.{" "}
          <button className="underline" onClick={() => void q.refetch()}>
            Retry
          </button>
        </p>
      ) : rows.length ? (
        rows.map((row) => (
          <AssignmentCard
            key={`${row.id}:${row.updated_at}`}
            row={row}
            name={names.get(row.rep_id) ?? "Rep"}
            manager={access.manager}
            onChange={() => q.refetch()}
          />
        ))
      ) : (
        <div className="figma-empty" role="status">
          <ClipboardCheck aria-hidden size={24} strokeWidth={1.7} />
          <p>
            {
              {
                active: "No active assignments",
                follow_up: "No follow-ups due",
                completed: "No completed assignments yet",
              }[filter]
            }
          </p>
        </div>
      )}
    </section>
  );
}

function BackToCoaching({ id }: { id?: string }) {
  return (
    <Link
      className="figma-button"
      to="/app/v2"
      search={{ area: "development", view: "assignments", id }}
    >
      <ArrowLeft size={16} aria-hidden />
      {id ? "Back to assignment" : "Back to assignments"}
    </Link>
  );
}
