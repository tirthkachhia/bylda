import { useState } from "react";
import type { Conversation } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Field, Modal, Notice } from "./primitives";
export function CallExchangeActions({
  conversation,
  mode,
  onClose,
}: {
  conversation: Conversation;
  mode: "save" | "share" | "dispute" | null;
  onClose: () => void;
}) {
  const { data, setData, role, service, notify } = useWorkspace();
  const [title, setTitle] = useState("Responding before clarifying a hesitation"),
    [collection, setCollection] = useState("Objection handling"),
    [recipient, setRecipient] = useState(""),
    [note, setNote] = useState("Listen at 09:06. What would you ask here?"),
    [reason, setReason] = useState(""),
    [context, setContext] = useState(""),
    [review, setReview] = useState(false),
    [anonymize, setAnonymize] = useState(true),
    [teamExample, setTeamExample] = useState(false);
  function save() {
    if (service.mode !== "demo") {
      notify("Source saving requires an authorized backend adapter. No change was saved.");
      return;
    }
    setData({
      ...data,
      knowledge: [
        ...data.knowledge,
        {
          id: crypto.randomUUID(),
          title: title.trim(),
          maturity: "observation",
          version: 1,
          guidance: `${collection}: ${title.trim()}`,
          evidenceIds: conversation.evidence.map((e) => e.id),
          visibility: role === "manager" ? "organization" : "personal",
        },
      ],
    });
    notify(
      "Illustrative observation saved in memory. It is not reviewed guidance and no backend write occurred.",
    );
    onClose();
  }
  return (
    <Modal
      title={
        mode === "save"
          ? "Save to knowledge"
          : mode === "share"
            ? "Share this exchange"
            : "Dispute a finding"
      }
      description={`${conversation.title} · selected evidence window. Source summaries remain distinct from transcript.`}
      open={mode !== null}
      onClose={onClose}
    >
      {mode === "save" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="What this shows">
            <input required value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Collection">
            <select value={collection} onChange={(e) => setCollection(e.target.value)}>
              <option>Objection handling</option>
              <option>Discovery techniques</option>
              <option>Reviewed examples</option>
            </select>
          </Field>
          <label className="b2-checkbox">
            <input type="checkbox" disabled={!conversation.recordingUrl} />
            Include original audio range (unavailable)
          </label>
          <label className="b2-checkbox">
            <input
              type="checkbox"
              checked={anonymize}
              onChange={(e) => setAnonymize(e.target.checked)}
            />
            Remove buyer identifiers
          </label>
          <Notice>
            Saved as an observation. It becomes reviewed guidance only after an authorized reviewer
            approves it. Demonstration saving does not modify the source.
          </Notice>
          <Action primary type="submit" disabled={!title.trim()}>
            Save demonstration observation
          </Action>
        </form>
      ) : mode === "share" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setReview(true);
          }}
        >
          <Field label="With">
            <select
              required
              value={recipient}
              onChange={(e) => {
                setRecipient(e.target.value);
                setReview(false);
              }}
            >
              <option value="">Choose an authorized recipient</option>
              {data.people
                .filter((p) => role === "manager" || p.id === conversation.representativeId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Note">
            <textarea
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setReview(false);
              }}
            />
          </Field>
          <label className="b2-checkbox">
            <input type="checkbox" checked readOnly />
            Share only the selected evidence window
          </label>
          <label className="b2-checkbox">
            <input
              type="checkbox"
              disabled={role !== "manager"}
              checked={teamExample}
              onChange={(e) => {
                setTeamExample(e.target.checked);
                setReview(false);
              }}
            />
            Allow use as a team example
          </label>
          {review ? (
            <Notice>
              Review: {data.people.find((p) => p.id === recipient)?.name} · {conversation.title} ·
              selected window only. No link, notification or email was created. Source access must
              be authorized by the backend.
            </Notice>
          ) : (
            <Action primary type="submit">
              Review share
            </Action>
          )}
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            notify(
              "Review note validated locally. No finding was changed or manager notification sent.",
            );
          }}
        >
          <Field label="What did the finding get wrong?">
            <select required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose a reason</option>
              <option>The buyer had already explained the concern</option>
              <option>This was not an objection</option>
              <option>The transcript or speaker is wrong</option>
              <option>A direct answer was the right choice here</option>
            </select>
          </Field>
          <Field label="Add context">
            <textarea value={context} onChange={(e) => setContext(e.target.value)} />
          </Field>
          <Notice>
            The original source is preserved. Review status and evidence strength stay separate.
          </Notice>
          <Action primary type="submit" disabled={!reason}>
            Review demonstration dispute
          </Action>
        </form>
      )}
      <Action onClick={onClose}>Cancel</Action>
    </Modal>
  );
}
