import { Signature, Imprint, Voice, Contours } from "./Edition";
import {
  AudioLines,
  ArrowUp,
  ArrowDown,
  GitBranch,
  Reply,
  MessageSquare,
  ChevronsDownUp,
  MessageCircle,
  Lightbulb,
  HelpCircle,
  ArrowUpRight,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  History,
  SquarePen,
  X,
} from "lucide-react";
import { askSpecimen } from "@/lib/bylda-v2/ask-specimens";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AskMessage, AskThread, ActionConfirmation } from "@/lib/bylda-v2/types";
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
  const [threads, setThreads] = useState<AskThread[]>([]);
  const [threadId, setThreadId] = useState<string>();
  const [showThreads, setShowThreads] = useState(false);
  const [search, setSearch] = useState("");
  const restoring = useRef<AbortController | null>(null);
  const [scope, setScope] = useState(currentScope);
  const subject = scope.split(" · ")[0].split(":")[0];
  const currentView = scope.split(" · ")[0] === currentScope.split(" · ")[0];
  const scopeLabel =
    (
      {
        personal: "My conversations",
        call: currentView ? "This call" : "Saved call",
        report: currentView ? "This report" : "Saved report",
        reports: "Reports",
        calls: scope.startsWith("calls:") ? "Selected rep" : "Calls",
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
  const [replyTo, setReplyTo] = useState<AskMessage>();
  const [starters, setStarters] = useState(false);
  const [aboveLatest, setAboveLatest] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = room.current;
    el?.showModal?.();
    setReplyTo(undefined);
    setStarters(false);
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
  const lastMessage = messages.at(-1)?.id;
  useLayoutEffect(() => {
    // Move just the chat viewport. Keep the beginning of a long answer in view.
    const list = feed.current;
    if (list && latest.current) {
      list.scrollTop = latest.current.offsetTop;
    }
    setAboveLatest(false);
  }, [lastMessage, showThreads, starters, restored]);

  useEffect(() => {
    if (!scopeOpen || !room.current) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest(".ed-scope"))
        setScopeOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [scopeOpen]);

  function switchScope(next: string) {
    setScopeOpen(false);
    if (!service.listThreads) return setScope(next);
    void openChat(next);
  }
  async function openChat(next: string, selected?: AskThread, fresh = false) {
    restoring.current?.abort();
    const controller = new AbortController();
    restoring.current = controller;
    const signal = controller.signal;
    setShowThreads(false);
    setScopeOpen(false);
    setSearch("");
    setReplyTo(undefined);
    setStarters(false);
    setDraft("");
    setError("");
    setScope(next);
    setMessages([]);
    setRestored(false);
    setThreadId(undefined);
    try {
      let active = selected;
      if (service.listThreads && !selected && !fresh) {
        const list = await service.listThreads(signal);
        if (signal.aborted) return;
        setThreads(list);
        active = list.find(
          (t) =>
            t.scope === next.split(" · ")[0] ||
            (next.startsWith("personal:") && t.scope.startsWith("personal:")),
        );
        if (active) setScope(active.scope);
      }
      if (fresh || (service.listThreads && !active)) {
        setThreadId(crypto.randomUUID());
        return;
      }
      const history = active?.id
        ? await service.restoreConversation!(active.scope, signal, active.id)
        : await service.restoreConversation!(active?.scope ?? next, signal);
      if (signal.aborted) return;
      setMessages(history);
      setThreadId(active?.id);
    } catch (error) {
      if (signal.aborted) return;
      // A failed restore must never inherit the last server conversation.
      setThreadId(crypto.randomUUID());
      setError(error instanceof Error ? error.message : "Conversation history could not load.");
    } finally {
      if (!signal.aborted) {
        setRestored(true);
        composer.current?.focus();
      }
    }
  }
  useEffect(() => {
    const initialScope = currentScope;
    setScope(initialScope);
    setDraft("");
    setScopeOpen(false);
    setBusy(false);
    setError("");
    setMessages([]);
    setRestored(false);
    setThreads([]);
    setShowThreads(false);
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
      void openChat(initialScope);
      return () => {
        restoring.current?.abort();
        request.current?.abort();
      };
    }
    setRestored(true);
    return () => request.current?.abort();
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
  async function send(e?: React.FormEvent, prompt = draft, parent = replyTo) {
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
    setReplyTo(undefined);
    setStarters(false);
    setScopeOpen(false);
    composer.current?.focus({ preventScroll: true });
    setMessages(thread);
    setDraft("");
    setBusy(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    try {
      const parentIndex = parent ? messages.findIndex((m) => m.id === parent.id) : -1;
      const context = parentIndex >= 0 ? [...messages.slice(0, parentIndex + 1), message] : thread;
      const response = await service.ask(context, scope, controller.signal, threadId);
      if (!controller.signal.aborted) {
        setMessages((v) => [...v, response]);
        if (service.listThreads) {
          const key = scope.split(" · ")[0];
          setThreads((list) => {
            const same = (t: AskThread) => t.id === threadId && t.scope === key;
            const title = list.find(same)?.title ?? message.content.slice(0, 100);
            return [
              { id: threadId, scope: key, title, updatedAt: new Date().toISOString() },
              ...list.filter((t) => !same(t)),
            ];
          });
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setMessages((current) => current.filter((entry) => entry.id !== message.id));
        setReplyTo(parent);
        setDraft(prompt);
        setError(e instanceof Error ? e.message : "The answer was interrupted. Try again.");
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function branch(answerId: string, question: string) {
    if (!service.branchChat || busy || request.current || !restored) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const id = await service.branchChat(scope, threadId, answerId, controller.signal);
      if (controller.signal.aborted) return;
      const next = {
        id,
        scope: scope.split(" · ")[0],
        title: "Branch · " + question.slice(0, 100),
        updatedAt: new Date().toISOString(),
      };
      setThreads((list) => [next, ...list]);
      await openChat(next.scope, next);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(error instanceof Error ? error.message : "Check Saved chats before trying again.");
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
      <button type="button" aria-pressed={currentView} onClick={() => switchScope(currentScope)}>
        Current view
      </button>
      <button
        type="button"
        aria-pressed={!currentView && subject === "personal"}
        onClick={() => switchScope(`personal:${personalId} · own and shared evidence`)}
      >
        My conversations
      </button>
      {role === "manager" && (
        <button
          type="button"
          aria-pressed={!currentView && subject === "workspace"}
          onClick={() => switchScope("workspace · Authorized retained evidence")}
        >
          Team workspace
        </button>
      )}
    </div>
  );
  if (service.mode === "live") {
    const turns = messages.flatMap<{ question: string; answer?: AskMessage }>((m, i) => {
      if (m.role === "assistant")
        return [
          { question: messages[i - 1]?.role === "user" ? messages[i - 1].content : "", answer: m },
        ];
      if (messages[i + 1]?.role === "assistant") return [];
      return [{ question: m.content, answer: undefined }];
    });
    const reading = turns.length > 0 && !starters;
    const target = replyTo ? turns.find((turn) => turn.answer?.id === replyTo.id) : turns.at(-1);
    const active = target?.answer;
    const suggestions =
      active?.historyId &&
      !busy &&
      !draft &&
      reading &&
      active.sources?.some((s) => s.speaker === "customer") &&
      !/contact restriction/i.test(active.content)
        ? /\bTry:/i.test(active.content)
          ? ([
              ["Make it shorter", ChevronsDownUp],
              ["Less salesy", MessageCircle],
            ] as const)
          : ([
              ["What should I say instead?", Lightbulb],
              ["Why?", HelpCircle],
            ] as const)
        : [];
    return (
      <dialog
        ref={room}
        className="ed-room"
        aria-label="Ask Bylda conversation"
        data-reading={reading && !showThreads}
        onCancel={onClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <header>
          <button onClick={onClose} aria-label="Return to workspace">
            <Signature />
          </button>
          <div
            className="ed-scope"
            onBlur={(event) => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                setScopeOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && scopeOpen) {
                event.preventDefault();
                event.stopPropagation();
                setScopeOpen(false);
                event.currentTarget.querySelector("button")?.focus();
              }
            }}
          >
            <button
              disabled={busy || !restored}
              aria-expanded={scopeOpen}
              onClick={() => setScopeOpen((v) => !v)}
            >
              <span>{scopeLabel}</span> <ChevronDown size={15} />
            </button>
            {scopeMenu}
          </div>
          {service.listThreads && (
            <>
              <button
                aria-label="Saved chats"
                title="Saved chats"
                aria-expanded={showThreads}
                disabled={busy || !restored}
                onClick={() => {
                  setScopeOpen(false);
                  setSearch("");
                  setShowThreads((v) => !v);
                }}
              >
                <History size={18} />
              </button>
              <button
                aria-label="New chat"
                title="New chat"
                disabled={busy || !restored}
                onClick={() => void openChat(scope, undefined, true)}
              >
                <SquarePen size={18} />
              </button>
            </>
          )}
          {!service.listThreads && turns.length > 0 && !showThreads && (
            <button
              disabled={busy}
              className="ed-revisit"
              onClick={() => {
                setStarters(reading);
                setReplyTo(undefined);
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
        {showThreads ? (
          <section className="ed-chats" aria-label="Saved conversations">
            <input
              type="search"
              aria-label="Search saved chats"
              placeholder="Search saved chats"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div>
              {threads
                .filter((t) => t.title.toLowerCase().includes(search.trim().toLowerCase()))
                .map((t) => (
                  <button
                    key={t.scope + ":" + t.id}
                    aria-current={
                      t.id === threadId && t.scope === scope.split(" · ")[0] ? "true" : undefined
                    }
                    onClick={() => void openChat(t.scope, t)}
                  >
                    <MessageSquare size={16} aria-hidden="true" />
                    <strong>{t.title}</strong>
                    <small>
                      {t.scope.split(":")[0]} ·{" "}
                      {new Date(t.updatedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </small>
                  </button>
                ))}
            </div>
            <p>
              {threads.length ? "No matching chats." : "Your first question starts a saved chat."}
            </p>
          </section>
        ) : (
          <div className="ed-room-body">
            {reading ? (
              <div className="ed-conversation">
                <div
                  className="ed-feed"
                  ref={feed}
                  role="region"
                  aria-label="Conversation"
                  tabIndex={0}
                  onScroll={(event) => {
                    const list = event.currentTarget;
                    if (latest.current) {
                      const distance =
                        latest.current.offsetTop - list.scrollTop - list.clientHeight;
                      // Leave room for the toolbar to resize without toggling back and forth.
                      setAboveLatest(
                        (above) => distance > 0 || (above && distance > -60 && list.scrollTop > 0),
                      );
                    }
                  }}
                >
                  {turns.map((current, i) => {
                    const { answer, question } = current;
                    const newest = i === turns.length - 1;
                    return (
                      <article
                        key={answer?.id ?? i}
                        className="ed-answer"
                        ref={newest ? latest : undefined}
                      >
                        {question && <h2>{question}</h2>}
                        <section>
                          <div className="ed-byline">
                            <Voice /> Bylda
                            {answer && !newest && (
                              <button
                                type="button"
                                disabled={busy}
                                aria-pressed={replyTo?.id === answer.id}
                                onClick={() => {
                                  setReplyTo(answer);
                                  composer.current?.focus({ preventScroll: true });
                                }}
                              >
                                <Reply size={15} /> Reply
                              </button>
                            )}
                            {answer?.historyId &&
                              !!answer.sources?.length &&
                              service.branchChat && (
                                <button
                                  type="button"
                                  disabled={busy || !!draft.trim()}
                                  aria-label="Start new chat from this answer"
                                  title="Start new chat from this answer"
                                  onClick={() => void branch(answer.historyId!, question)}
                                >
                                  <GitBranch size={16} />
                                </button>
                              )}
                          </div>
                          {answer ? (
                            <>
                              <AnswerContent answer={answer} newest={newest} onClose={onClose} />
                              {!answer.sources?.length &&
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
                                    onClick={() => void send(undefined, current.question, answer)}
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
                        </section>
                      </article>
                    );
                  })}
                </div>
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
              {replyTo && (
                <div className="ed-reply">
                  <Reply size={15} />
                  <span>
                    Replying to <strong>{target?.question || replyTo.content}</strong>
                  </span>
                  <button
                    aria-label="Cancel reply"
                    onClick={() => {
                      setReplyTo(undefined);
                      composer.current?.focus();
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
              {aboveLatest && !replyTo ? (
                <div className="ed-prompts ed-followups">
                  <button
                    type="button"
                    onClick={() => {
                      if (feed.current && latest.current)
                        feed.current.scrollTop = latest.current.offsetTop;
                      composer.current?.focus({ preventScroll: true });
                    }}
                  >
                    <ArrowDown size={16} />
                    Latest answer
                  </button>
                </div>
              ) : (
                !!suggestions.length && (
                  <div
                    className="ed-prompts ed-followups"
                    role="group"
                    aria-label="Suggested follow-ups"
                  >
                    {suggestions.map(([text, Icon]) => (
                      <button type="button" key={text} onClick={() => void send(undefined, text)}>
                        <Icon size={16} aria-hidden="true" />
                        {text}
                      </button>
                    ))}
                  </div>
                )
              )}
              <form onSubmit={(event) => void send(event)}>
                <input
                  ref={composer}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={reading ? "Ask a follow-up…" : "Ask about your calls…"}
                  aria-label="Message to Ask Bylda"
                  maxLength={2000}
                />
                <button
                  aria-label="Send"
                  type="submit"
                  disabled={busy || !restored || !draft.trim()}
                >
                  <ArrowUp size={22} />
                </button>
              </form>
              {!reading && (
                <div className="ed-prompts" role="group" aria-label="Suggested questions">
                  {prompts.map((t) => (
                    <button key={t} disabled={!restored} onClick={() => void send(undefined, t)}>
                      {t} <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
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

// Each answer owns its excerpt selection, including when a thread has repeated questions.
function AnswerContent({
  answer,
  newest,
  onClose,
}: {
  answer: AskMessage;
  newest: boolean;
  onClose: () => void;
}) {
  const { go } = useWorkspace();
  const [clip, setClip] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const evidence = useRef<HTMLDetailsElement>(null);
  const sources = answer.sources ?? [];
  const source = sources[clip];
  return (
    <>
      <p aria-live={newest ? "polite" : "off"}>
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
              aria-pressed={expanded && clip === i}
              onClick={() => {
                setClip(i);
                if (evidence.current) evidence.current.open = true;
                evidence.current?.focus({ preventScroll: true });
                evidence.current?.scrollIntoView?.({ block: "nearest" });
              }}
            >
              [{sources[i].id}]
            </button>
          ));
        })}
      </p>
      {source || answer?.salesSources?.length ? (
        <details
          className="ed-sources"
          ref={evidence}
          onToggle={(event) => setExpanded(event.currentTarget.open)}
          tabIndex={-1}
        >
          <summary>
            <AudioLines size={16} />
            {answer.salesSources?.length ? "Linked calls" : "Call evidence"}
            <ChevronDown size={15} />
          </summary>
          {answer?.salesSources?.length ? (
            <>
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
              {sources.length > 1 && (
                <div className="ed-caption">
                  <span>
                    Excerpt {clip + 1} of {sources.length}
                  </span>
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
                </div>
              )}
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
                  {source.seconds != null && time(source.seconds) + " · "}
                  {source.speaker === "rep"
                    ? "Rep"
                    : source.speaker === "customer"
                      ? "Customer"
                      : source.speaker}
                </span>
                <q>{source.text}</q>
                <span>
                  Open in call <ArrowUpRight size={17} />
                </span>
              </button>
            </>
          ) : null}
        </details>
      ) : null}
    </>
  );
}
