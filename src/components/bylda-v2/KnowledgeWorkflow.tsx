import { useState } from "react";
import { saveKnowledgeDraft, reviewKnowledgeDraft } from "@/lib/bylda-v2/knowledge";
import type { KnowledgeObject } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Notice, Section } from "./primitives";

export function KnowledgeWorkflow() {
  const { data, setData, location, role, service, notify } = useWorkspace();
  const object = data.knowledge.find((k) => k.id === (location.id ?? "price-handling"));
  const [draft, setDraft] = useState<NonNullable<KnowledgeObject["draft"]>>(
    () =>
      object?.draft ?? {
        version: (object?.version ?? 0) + 1,
        title: object?.title ?? "",
        guidance: object?.guidance ?? "",
        whenToUse: "",
        avoid: "",
        changeNote: "",
        status: "draft",
      },
  );
  const [error, setError] = useState("");
  if (!object)
    return (
      <Empty
        title="Knowledge object unavailable"
        action={<Go area="knowledge">Back to knowledge</Go>}
      />
    );
  const editing = location.view === "edit",
    approval = location.view === "approval",
    history = location.view === "version-history";
  if ((editing || approval) && role !== "manager" && object.visibility !== "personal")
    return (
      <Empty
        title="Organization knowledge editing requires a reviewer"
        action={<Go area="knowledge">Back to knowledge</Go>}
      />
    );
  function update(next: KnowledgeObject) {
    if (service.mode !== "demo") {
      notify("This operation requires an authorized versioned backend write. No changes saved.");
      return;
    }
    setData({ ...data, knowledge: data.knowledge.map((k) => (k.id === next.id ? next : k)) });
    notify(
      "Demonstration knowledge state updated locally. No team notification or backend write occurred.",
    );
  }
  function save(submit: boolean) {
    try {
      update(
        saveKnowledgeDraft(
          object!,
          { ...draft, status: submit ? "submitted" : "draft" },
          object!.version,
        ),
      );
      if (submit) setDraft((d) => ({ ...d, status: "submitted" }));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Draft could not be saved.");
    }
  }
  function review(decision: "approve" | "changes" | "reject") {
    try {
      update(reviewKnowledgeDraft(object!, decision, object!.version));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review could not be saved.");
    }
  }
  return (
    <>
      <div className="b2-toolbar">
        <Go area="knowledge">Knowledge</Go>
        <h1>
          {history
            ? "Version history"
            : approval
              ? `Review v${object.draft?.version ?? object.version + 1} before publishing`
              : editing
                ? `Edit · ${object.title}`
                : object.title}
        </h1>
        <span className="b2-meta">
          Published v{object.version}
          {object.draft ? ` · ${object.draft.status} v${object.draft.version}` : ""}
        </span>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {history ? (
        <Section title="Immutable publication history">
          {[
            ...(object.history ?? []),
            { version: object.version, title: object.title, guidance: object.guidance },
          ]
            .reverse()
            .map((version) => (
              <section className="b2-section" key={version.version}>
                <h2>Version {version.version}</h2>
                <p>{version.title}</p>
                <p>{version.guidance}</p>
              </section>
            ))}
          {!object.history?.length && (
            <Notice>
              Only the current published version is supplied. Earlier versions have not been
              fabricated.
            </Notice>
          )}
        </Section>
      ) : approval ? (
        <>
          <div className="b2-two-columns">
            <Section title={`Published · v${object.version}`}>
              <h2>{object.title}</h2>
              <p>{object.guidance}</p>
            </Section>
            <Section title={`Proposed · v${object.draft?.version ?? object.version + 1}`}>
              <h2>{object.draft?.title ?? "No submitted draft"}</h2>
              <p>{object.draft?.guidance}</p>
              <p>Change: {object.draft?.changeNote ?? "Unavailable"}</p>
              <p>Avoid: {object.draft?.avoid}</p>
            </Section>
          </div>
          <Field label="Comment to the author">
            <textarea />
          </Field>
          <Notice>
            Publishing keeps the earlier version. Review status is separate from evidence strength.
            Demonstration actions do not notify the team.
          </Notice>
          <div className="b2-actions">
            <Action
              primary
              disabled={object.draft?.status !== "submitted"}
              onClick={() => review("approve")}
            >
              Approve and publish demonstration
            </Action>
            <Action
              disabled={object.draft?.status !== "submitted"}
              onClick={() => review("changes")}
            >
              Request changes
            </Action>
            <Action
              disabled={object.draft?.status !== "submitted"}
              onClick={() => review("reject")}
            >
              Reject
            </Action>
            <Go area="knowledge" view="edit" id={object.id}>
              Edit draft
            </Go>
          </div>
        </>
      ) : editing ? (
        <div className="b2-intelligence-layout">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(true);
            }}
          >
            <Field label="Title">
              <input
                required
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              />
            </Field>
            <Field label="When to use it">
              <textarea
                value={draft.whenToUse}
                onChange={(e) => setDraft((d) => ({ ...d, whenToUse: e.target.value }))}
              />
            </Field>
            <Field label="What to do">
              <textarea
                required
                value={draft.guidance}
                onChange={(e) => setDraft((d) => ({ ...d, guidance: e.target.value }))}
              />
            </Field>
            <Field label="Avoid">
              <textarea
                value={draft.avoid}
                onChange={(e) => setDraft((d) => ({ ...d, avoid: e.target.value }))}
              />
            </Field>
            <Field label="What changed in this version">
              <textarea
                required
                value={draft.changeNote}
                onChange={(e) => setDraft((d) => ({ ...d, changeNote: e.target.value }))}
              />
            </Field>
            <div className="b2-actions">
              <Action primary type="submit">
                Submit for approval
              </Action>
              <Action onClick={() => save(false)}>Save draft</Action>
              <Go area="knowledge">Discard unsaved edits</Go>
            </div>
            {object.draft?.status === "submitted" && (
              <Go area="knowledge" view="approval" id={object.id}>
                Review submitted draft
              </Go>
            )}
          </form>
          <aside className="b2-inspector">
            <Section title="Source evidence">
              <p>The source moment is not linked to a recording in this demonstration.</p>
            </Section>
            <Section title="Reviewer">
              <p>Taylor Brooks</p>
            </Section>
            <Notice>Published v{object.version} stays available while this draft is edited.</Notice>
          </aside>
        </div>
      ) : (
        <>
          <Section title={object.title}>
            <p>{object.guidance}</p>
            <p className="b2-meta">
              {object.maturity} · v{object.version}
            </p>
          </Section>
          <div className="b2-actions">
            <Go area="knowledge" view="edit" id={object.id}>
              Propose a change
            </Go>
            <Go area="knowledge" view="version-history" id={object.id}>
              Version history
            </Go>
          </div>
        </>
      )}
    </>
  );
}
