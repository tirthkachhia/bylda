import { Signature, Imprint, Voice, Contours } from "./Edition";
import {
  AudioLines,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  X,
} from "lucide-react";
import { askSpecimen } from "@/lib/bylda-v2/ask-specimens";
import { useEffect, useRef, useState } from "react";
import type { AskMessage, ActionConfirmation } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Field, Go, Notice } from "./primitives";
import { contextScope } from "@/lib/bylda-v2/ask-scope";
import { ActionOutcomeError } from "@/lib/bylda-v2/action-error";
import { time } from "@/lib/bylda-v2/format";
import { FingerprintView, EvidenceTimeline, Position } from "./visualizations";
import { measure } from "@/lib/bylda-v2/fixtures";
export function Ask({ onClose, scenario }: { onClose: () => void; scenario?: string }) {
  const { service, role, location, notify, personalId, data, go } = useWorkspace();
  const currentScope = contextScope(role, personalId, location.area, location.id, location.repId);
  const [scope, setScope] = useState(currentScope);
  const subject = scope.split(" · ")[0].split(":")[0];
  const scopeLabel =
    (
      {
        personal: "My conversations",
        call: "This call",
        report: "This report",
        reports: "Reports",
        calls: "Calls",
        workspace: "Team workspace",
      } as Record<string, string>
    )[subject] ?? "Workspace";
  const prompts =
    subject === "call"
      ? [
          "Where could the rep have clarified a concern?",
          service.mode === "live" ? "What is the CRM outcome?" : "Show the buyer’s exact words",
          "What should the rep try next?",
        ]
      : subject === "report" || subject === "reports"
        ? [
            "What changed in the latest report?",
            "Which calls support the findings?",
            "What should I cover in the next one-on-one?",
          ]
        : location.area === "development"
          ? [
              "Which coaching plans need follow-up?",
              "How has performance changed?",
              "Show examples to practice",
            ]
          : role === "manager" && subject !== "personal"
            ? [
                "Who needs coaching first?",
                "Show a missed objection",
                service.mode === "live" ? "Show sales outcomes" : "Which behaviors are improving?",
              ]
            : [
                "What should I practice next?",
                "Show clarification evidence",
                "Review a coaching objective",
              ];
  const room = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<number | null>(null);
  const [clip, setClip] = useState(0);
  const evidence = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = room.current;
    el?.showModal?.();
    setPage(null);
    setClip(0);
    return () => el?.close?.();
  }, [service]);
  const storageKey = `bylda-v2:demo:chat:${role}:${personalId}`;
  const [messages, setMessages] = useState<AskMessage[]>([]),
    [draft, setDraft] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [restored, setRestored] = useState(false),
    [scopeOpen, setScopeOpen] = useState(false);
  const composer = useRef<HTMLInputElement>(null),
    scroller = useRef<HTMLDivElement>(null),
    request = useRef<AbortController | null>(null);
  useEffect(() => {
    const initialScope = currentScope;
    setScope(initialScope);
    setDraft("");
    setScopeOpen(false);
    setBusy(false);
    setError("");
    setMessages([]);
    setRestored(false);
    composer.current?.focus();
    if (service.mode === "demo") {
      try {
        const saved = scenario
          ? askSpecimen(scenario, initialScope, role)
          : JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
        if (
          Array.isArray(saved) &&
          saved.every(
            (m) =>
              m &&
              typeof m.content === "string" &&
              (m.role === "user" || m.role === "assistant") &&
              Array.isArray(m.evidenceIds),
          )
        ) {
          setMessages(saved);
          if (saved.at(-1)?.scope) setScope(saved.at(-1).scope);
        }
      } catch {
        /* Storage is optional. */
      }
    }
    if (service.mode === "live" && service.restoreConversation) {
      const controller = new AbortController();
      void service
        .restoreConversation(initialScope, controller.signal)
        .then((history) => {
          if (!controller.signal.aborted) setMessages(history);
        })
        .catch((error) => {
          if (!controller.signal.aborted)
            setError(
              error instanceof Error ? error.message : "Conversation history could not load.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setRestored(true);
        });
      return () => {
        controller.abort();
        request.current?.abort();
      };
    }
    setRestored(true);
    return () => request.current?.abort();
    // Explicit menu changes keep the conversation. A different view restores its own history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, storageKey, currentScope]);
  useEffect(() => {
    if (restored && service.mode === "demo")
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-50)));
      } catch {
        /* Storage can be disabled. */
      }
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "instant" });
  }, [messages, restored, service.mode, storageKey]);
  async function send(e?: React.FormEvent, prompt = draft) {
    e?.preventDefault();
    if (!prompt.trim() || busy || !restored || (request.current && !request.current.signal.aborted))
      return;
    if (prompt.trim().length > 2000) {
      setError("Keep your question to 2,000 characters.");
      return;
    }
    const message: AskMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: prompt.trim(),
        scope,
        evidenceIds: [],
      },
      thread = [...messages, message];
    setPage(null);
    setClip(0);
    setScopeOpen(false);
    setMessages(thread);
    setDraft("");
    setBusy(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await service.ask(thread, scope, controller.signal);
      if (!controller.signal.aborted) setMessages((v) => [...v, response]);
    } catch (e) {
      if (!controller.signal.aborted) {
        setMessages((current) => current.filter((entry) => entry.id !== message.id));
        setDraft(prompt);
        setError(e instanceof Error ? e.message : "The answer was interrupted. Try again.");
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function execute(messageId: string, action: ActionConfirmation) {
    setMessages((v) =>
      v.map((m) => (m.id === messageId ? { ...m, action: { ...action, status: "executing" } } : m)),
    );
    try {
      const result = await service.execute(action);
      setMessages((v) => v.map((m) => (m.id === messageId ? { ...m, action: result.value } : m)));
      notify(
        result.persisted
          ? "Action saved."
          : "Demonstration action completed. No external change was made.",
      );
    } catch (e) {
      setMessages((v) =>
        v.map((m) =>
          m.id === messageId
            ? {
                ...m,
                action: {
                  ...action,
                  status: e instanceof ActionOutcomeError ? e.outcome : "uncertain",
                },
              }
            : m,
        ),
      );
      setError(e instanceof Error ? e.message : "Action failed.");
    }
  }
  const reviewAction = (message: AskMessage) =>
    message.action && (
      <section className="b2-action-review">
        <p className="b2-meta">ACTION · {message.action.status}</p>
        <h3>{message.action.summary}</h3>
        {message.action.status === "review" ? (
          <>
            <p>Review the scope and participants before confirming.</p>
            <Action primary onClick={() => void execute(message.id, message.action!)}>
              {service.mode === "demo" ? "Confirm demonstration action" : "Confirm action"}
            </Action>
          </>
        ) : message.action.status === "uncertain" ? (
          <Notice tone="warning">
            The server has not confirmed this action. Check its status before retrying; the same
            idempotency key must be used.
            <Action
              onClick={() => {
                const action = message.action!;
                if (!service.checkAction) return;
                void service
                  .checkAction(action)
                  .then((result) =>
                    setMessages((v) =>
                      v.map((m) => (m.id === message.id ? { ...m, action: result } : m)),
                    ),
                  )
                  .catch((e) =>
                    setError(
                      e instanceof Error ? e.message : "The action status is still unknown.",
                    ),
                  );
              }}
            >
              Check status
            </Action>
          </Notice>
        ) : message.action.status === "failed" ? (
          <Notice tone="error">
            No success is confirmed. Return to the objective and verify its state.
          </Notice>
        ) : message.action.status === "success" ? (
          <Notice>
            {service.mode === "demo"
              ? "Demonstration completed. No objective was assigned or monitor created."
              : "Saved and confirmed by the server."}
          </Notice>
        ) : (
          <p role="status">Executing…</p>
        )}
      </section>
    );
  const scopeMenu = scopeOpen && (
    <div className="b2-ask-scope">
      <Action
        onClick={() => {
          setScope(currentScope);
          setScopeOpen(false);
        }}
      >
        Current view
      </Action>
      <Action
        onClick={() => {
          setScope(`personal:${personalId} · own and shared evidence`);
          setScopeOpen(false);
        }}
      >
        My conversations
      </Action>
      {role === "manager" && (
        <Action
          onClick={() => {
            setScope("workspace · Last 30 days");
            setScopeOpen(false);
          }}
        >
          Team workspace
        </Action>
      )}
    </div>
  );
  if (service.mode === "live") {
    const pages = messages.flatMap<{ question: string; answer?: AskMessage }>((m, i) => {
      if (m.role === "assistant")
        return [
          { question: messages[i - 1]?.role === "user" ? messages[i - 1].content : "", answer: m },
        ];
      if (messages[i + 1]?.role === "assistant") return [];
      return [{ question: m.content, answer: undefined }];
    });
    const index = page ?? pages.length - 1;
    const current = pages[index];
    const answer = current?.answer;
    const sources = answer?.sources ?? [];
    const source = sources[clip];
    const reading = !!current;
    return (
      <dialog
        ref={room}
        className="ed-room"
        aria-label="Ask Bylda conversation"
        data-reading={reading}
        onCancel={onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <header>
          <button onClick={onClose} aria-label="Return to workspace">
            <Signature />
          </button>
          <div className="ed-scope">
            <button aria-expanded={scopeOpen} onClick={() => setScopeOpen((v) => !v)}>
              {scopeLabel} <ChevronDown size={15} />
            </button>
            {scopeMenu}
          </div>
          {pages.length > 0 && (
            <button
              disabled={busy}
              className="ed-revisit"
              onClick={() => {
                setPage(reading ? -1 : null);
                setClip(0);
                setScopeOpen(false);
                composer.current?.focus();
              }}
            >
              {reading ? "Ask another" : "Latest answer"}
            </button>
          )}
          <button onClick={onClose} aria-label="Close">
            <kbd>esc</kbd>
            <X size={21} />
          </button>
        </header>
        <div className="ed-room-body">
          {reading ? (
            <div key={index} className="ed-answer">
              <section>
                <div className="ed-caption">
                  <Voice /> Ask Bylda
                  {pages.length > 1 && (
                    <select
                      aria-label="Question history"
                      disabled={busy}
                      value={index}
                      onChange={(e) => {
                        setPage(Number(e.target.value));
                        setClip(0);
                      }}
                    >
                      {pages.map((p, i) => (
                        <option key={i} value={i}>
                          {String(i + 1).padStart(2, "0")} / {String(pages.length).padStart(2, "0")}{" "}
                          · {p.question || "Answer"}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {current.question && <h2>{current.question}</h2>}
                <div aria-live="polite">
                  {answer ? (
                    <>
                      <p>
                        {answer.content.split(/(\[\d+(?:,\s*\d+)*\])/g).map((part, position) => {
                          if (position % 2 === 0) return part;
                          const ids = part.slice(1, -1).split(/,\s*/);
                          const indices = ids.map((id) => sources.findIndex((s) => s.id === id));
                          if (indices.some((i) => i < 0)) return part;
                          return indices.map((i) => (
                            <button
                              type="button"
                              key={position + "-" + i}
                              className="ed-citation"
                              aria-label={"Show excerpt " + sources[i].id}
                              aria-pressed={clip === i}
                              onClick={() => {
                                setClip(i);
                                evidence.current?.focus({ preventScroll: true });
                                evidence.current?.scrollIntoView?.({ block: "nearest" });
                              }}
                            >
                              [{sources[i].id}]
                            </button>
                          ));
                        })}
                      </p>
                      {!sources.length &&
                        current.question &&
                        !answer.action &&
                        !answer.salesSources &&
                        /^(?:I couldn’t find a supported answer|I couldn’t verify the answer|The saved evidence is insufficient)/.test(
                          answer.content,
                        ) && (
                          <Action
                            disabled={
                              busy ||
                              !restored ||
                              !!draft.trim() ||
                              (!!answer.scope && answer.scope !== scope)
                            }
                            onClick={() => void send(undefined, current.question)}
                          >
                            Check again
                          </Action>
                        )}
                      {reviewAction(answer)}
                    </>
                  ) : busy ? (
                    <p role="status">Reading available evidence…</p>
                  ) : (
                    <p>No answer available.</p>
                  )}
                </div>
              </section>
              {source || answer?.salesSources?.length ? (
                <aside ref={evidence} tabIndex={-1} aria-label="Answer evidence">
                  {answer?.salesSources?.length ? (
                    <>
                      <div className="ed-caption">
                        Linked calls · Latest {answer.salesSources.length}
                      </div>
                      {answer.salesSources.map((r) => (
                        <button
                          key={r.call}
                          className="b2-evidence-reference"
                          onClick={() => {
                            onClose();
                            go("call", undefined, r.call);
                          }}
                        >
                          {r.label} <ArrowUpRight size={17} />
                        </button>
                      ))}
                    </>
                  ) : source ? (
                    <>
                      <div className="ed-caption">
                        Call evidence [{source.id}]{" "}
                        <span>
                          {clip + 1} / {sources.length}
                        </span>
                        {sources.length > 1 && (
                          <div className="ed-step">
                            <button
                              aria-label="Previous excerpt"
                              onClick={() => setClip((clip + sources.length - 1) % sources.length)}
                            >
                              <ArrowLeft size={16} />
                            </button>
                            <button
                              aria-label="Next excerpt"
                              onClick={() => setClip((clip + 1) % sources.length)}
                            >
                              <ArrowRight size={16} />
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        className="b2-evidence-reference"
                        key={source.id}
                        onClick={() =>
                          go(
                            "call",
                            (source.runKind === "canonical" ? "canonical" : "source") +
                              ":" +
                              source.runId +
                              ":" +
                              source.turnId,
                            source.conversationId,
                          )
                        }
                      >
                        <span>
                          <AudioLines size={17} />{" "}
                          {source.seconds != null && time(source.seconds) + " · "}
                          {source.speaker === "rep" ? "Rep" : source.speaker}
                        </span>
                        <q>{source.text}</q>
                        <span>
                          Open in call <ArrowUpRight size={17} />
                        </span>
                      </button>
                    </>
                  ) : null}
                </aside>
              ) : null}
            </div>
          ) : (
            <div className="ed-intro">
              <div className="ed-aura" data-active={!!draft}>
                <Contours />
                <Imprint orb total={0} missed={0} busy={!!draft} />
              </div>
              <h2>Ask Bylda</h2>
            </div>
          )}
          <div className="ed-input">
            {error && <Notice tone="error">{error}</Notice>}
            <form onSubmit={send}>
              <input
                ref={composer}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={reading ? "Ask a follow-up…" : "Ask about your calls…"}
                aria-label="Message to Ask Bylda"
                maxLength={2000}
              />
              <button aria-label="Send" type="submit" disabled={busy || !restored || !draft.trim()}>
                <ArrowUp size={22} />
              </button>
            </form>
            {!reading && (
              <div className="ed-prompts">
                {prompts.map((t) => (
                  <button key={t} disabled={!restored} onClick={() => void send(undefined, t)}>
                    {t} <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </dialog>
    );
  }
  return (
    <section
      className="b2-ask-panel"
      aria-label="Ask Bylda conversation"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        <h2>Ask Bylda</h2>
        <Action onClick={onClose}>Close</Action>
        <span className="b2-meta">{scope}</span>
        <Action onClick={() => setScopeOpen((v) => !v)}>Change source</Action>
      </header>
      {scopeMenu}{" "}
      <div className="b2-ask-messages" ref={scroller} role="log" aria-live="polite">
        {!messages.length && (
          <div className="b2-ask-welcome">
            <h2>What would you like to understand?</h2>
            <p>Ask about a call, compare behaviors or prepare for coaching.</p>
            {prompts.map((t) => (
              <button
                className="b2-list-row"
                key={t}
                onClick={() => {
                  setDraft(t);
                  composer.current?.focus();
                }}
              >
                {t} <span>↗</span>
              </button>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <article className={`b2-message b2-message-${message.role}`} key={message.id}>
            <p className="b2-meta">{message.role === "user" ? "You" : "Bylda"}</p>
            <p>{message.content}</p>
            {message.snapshot && (
              <section className="b2-snapshot">
                <p className="b2-meta">INTELLIGENCE SNAPSHOT</p>
                <h3>{message.snapshot.title}</h3>
                {service.mode === "demo" &&
                  (message.snapshot.kind === "fingerprint" ? (
                    data.people[0] && <FingerprintView values={data.people[0].fingerprint} />
                  ) : message.snapshot.kind === "timeline" ? (
                    <EvidenceTimeline
                      evidence={data.conversations.find((c) => c.id === "acme")?.evidence ?? []}
                    />
                  ) : message.snapshot.kind === "report" ? (
                    <>
                      <p className="b2-editorial">
                        {data.reports.find((r) => r.id === message.snapshot?.id)?.headline ??
                          "Snapshot unavailable"}
                      </p>
                      <Go area="report" id={message.snapshot.id}>
                        Read publication
                      </Go>
                    </>
                  ) : (
                    <>
                      <p>{role === "manager" ? "Current period" : "Your observed opportunities"}</p>
                      <Position
                        value={role === "manager" ? measure(8, 26) : measure(2, 6)}
                        color="clarification"
                      />
                    </>
                  ))}
                <Go area="intelligence">Expand full view</Go>
              </section>
            )}
            {message.sources?.map((source) => (
              <button
                type="button"
                key={source.id}
                className="b2-evidence-reference"
                onClick={() =>
                  go(
                    "call",
                    `${source.runKind === "canonical" ? "canonical" : "source"}:${source.runId}:${source.turnId}`,
                    source.conversationId,
                  )
                }
              >
                <span className="b2-count">{time(source.seconds)}</span> {source.speaker}:{" "}
                {source.text}
              </button>
            ))}
            {service.mode === "demo" && message.evidenceIds.length > 0 && (
              <div className="b2-actions">
                <Go area="call" id="acme">
                  Acme · 09:06–09:44
                </Go>
              </div>
            )}
            {reviewAction(message)}{" "}
          </article>
        ))}
        {busy && <p role="status">Reading available evidence…</p>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      <form className="b2-ask-composer" onSubmit={send}>
        <input
          ref={composer}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={messages.length ? "Ask a follow-up…" : "Ask Bylda…"}
          aria-label="Message to Ask Bylda"
          maxLength={2000}
        />
        <Action type="submit" primary disabled={busy || !restored || !draft.trim()}>
          Send
        </Action>
        <small>
          Answers use evidence you have access to.
          {service.mode === "demo" ? " Illustrative responses; no LLM request." : ""}
        </small>
      </form>
    </section>
  );
}
