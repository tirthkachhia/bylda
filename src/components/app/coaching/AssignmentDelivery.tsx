import { Link2, Mail, Printer } from "lucide-react";
import { assignmentLink, emailDraft } from "./assignment-link";
import { useState } from "react";
import type { Rep } from "@/lib/coaching/types";
import "./assignment-delivery.css";

type Recipient = Pick<Rep, "id" | "name" | "email" | "user_id">;
export function DeliveryNotice({ people }: { people: Recipient[] }) {
  return (
    <div className="delivery-note">
      <b>In Bylda{people.length ? " · " + people.map((r) => r.name).join(", ") : ""}</b>
      <p>No automatic email. Save first to share a link, draft an email or print a PDF.</p>
      {people.some((r) => !r.user_id) && (
        <p>Reps without a linked account need workspace access first.</p>
      )}
    </div>
  );
}
export function AssignmentDelivery({
  people,
  view,
  id,
  title,
  due,
  note,
}: {
  people: Recipient[];
  view: "assignments" | "focus";
  id: string;
  title: string;
  due: string;
  note?: string | null;
}) {
  const [selected, select] = useState("");
  const [message, tell] = useState("");
  const rep = people.find((r) => r.id === selected) ?? people[0];
  if (!rep || !id) return null;
  const link = assignmentLink(window.location.origin, view, id);
  const draft = emailDraft(rep.email, link);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      tell("Link copied. Access is unchanged.");
    } catch {
      tell("Select the link below to copy it.");
    }
  }
  function print() {
    // Print only the selected person's assignment. Never print the surrounding manager workspace.
    const frame = document.createElement("iframe");
    frame.title = "Coaching print preview";
    frame.style.cssText = "position:fixed;width:1px;height:1px;bottom:0;left:0;border:0;opacity:0";
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      doc.title = "Bylda coaching focus";
      doc.body.style.cssText =
        "margin:40px;font:16px/1.55 system-ui;color:#222;overflow-wrap:anywhere";
      for (const [tag, text] of [
        ["strong", "Bylda · Coaching"],
        ["h1", title],
        ["p", rep.name],
        ["p", due],
        ["p", note ?? ""],
        ["p", link],
      ]) {
        if (!text) continue;
        const el = doc.createElement(tag);
        el.style.whiteSpace = "pre-wrap";
        el.textContent = text;
        doc.body.appendChild(el);
      }
      frame.contentWindow!.addEventListener("afterprint", () => frame.remove(), { once: true });
      frame.contentWindow!.print();
      window.setTimeout(() => frame.remove(), 120000);
    } catch {
      frame.remove();
      tell("Print preview is unavailable. Copy the link instead.");
    }
  }
  return (
    <details className="assignment-delivery" onToggle={() => tell("")}>
      <summary>Share assignment</summary>
      {people.length > 1 ? (
        <label>
          Send to{" "}
          <select
            value={rep.id}
            onChange={(e) => {
              select(e.target.value);
              tell("");
            }}
          >
            {people.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <strong>{rep.name}</strong>
      )}
      {draft && !local && rep.user_id && <span className="assignment-recipient">{rep.email}</span>}
      <p>
        {rep.user_id ? "Sign-in required." : "Link this rep’s account to give them access."}
        {local && " This link works only on this device."}
      </p>
      <div className="assignment-actions">
        <button className="share-copy" type="button" onClick={() => void copy()}>
          <Link2 size={16} aria-hidden />
          Copy link
        </button>
        {draft && !local && rep.user_id ? (
          <a className="share-email" href={draft} aria-label={`Draft email to ${rep.email}`}>
            <Mail size={16} aria-hidden />
            Draft email
          </a>
        ) : (
          <button type="button" disabled>
            <Mail size={16} aria-hidden />
            Draft email
          </button>
        )}
        <button type="button" onClick={print}>
          <Printer size={16} aria-hidden />
          Print / Save PDF
        </button>
      </div>
      {local ? (
        <small>Email is off in the local preview.</small>
      ) : !draft && rep.user_id ? (
        <small>Add a valid rep email to create a draft.</small>
      ) : null}
      <span role="status">{message}</span>
      {message.startsWith("Select") && (
        <input
          aria-label="Assignment link"
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      )}
    </details>
  );
}
