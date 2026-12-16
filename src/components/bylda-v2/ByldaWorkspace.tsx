import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Wordmark, AreaIcon } from "./Phantom";
import { Sparkles, Settings2, Bell, PanelLeft } from "lucide-react";
import { DockIcon } from "./DockIcon";
import { WorkspaceScopeControls } from "./live/WorkspaceScopeControls";
import type { FrontendService, Role, WorkspaceData } from "@/lib/bylda-v2/types";
import { emptyWorkspace } from "@/lib/bylda-v2/types";
import { canonicalViews } from "@/lib/bylda-v2/coverage";
import {
  WorkspaceContext,
  type Destination,
  type LocationState,
  type CallViewMemory,
} from "./context";
import { Home } from "./Home";
import { Calls, CallAnalysis } from "./Calls";
import { Behavioral, People, Prospects, Knowledge } from "./Intelligence";
import { Reports, ReportReader } from "./Reports";
import { Development } from "./Development";
import { Administration, SystemStates } from "./Administration";
import { Access, Onboarding } from "./Entry";
import { Ask } from "./Ask";
import { Action, Empty, Go, Modal, Notice } from "./primitives";
import { LiveWorkspacePage, LiveNotifications, WorkspaceQueryBoundary } from "./live/LiveWorkspace";
import { LiveInvitations } from "./live/LiveInvitations";
import { WorkspacePicker } from "@/components/app/WorkspacePicker";
import "@/styles/bylda-v2.css";
import "@/styles/phantom.css";
const demoDestinations: [Destination, string][] = [
  ["home", "Home"],
  ["calls", "Calls"],
  ["intelligence", "Intelligence"],
  ["reports", "Reports"],
];
export function ByldaWorkspace({
  service,
  role,
  location,
  onNavigate,
  personalId = "jordan",
  workspaceName,
  children,
  onSignOut,
}: {
  service: FrontendService;
  role: Role;
  location: LocationState;
  onNavigate: (location: LocationState) => void;
  personalId?: string;
  workspaceName?: string;
  children?: ReactNode;
  onSignOut?: () => Promise<void>;
}) {
  const [data, setData] = useState<WorkspaceData>(emptyWorkspace),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [askOpen, setAskOpen] = useState(false),
    [account, setAccount] = useState(false),
    [signingOut, setSigningOut] = useState(false),
    [notifications, setNotifications] = useState(false),
    [toast, setToast] = useState("");
  const [compact, setCompact] = useState(false);
  const live = service.mode === "live";
  const primaryDestinations: [Destination, string][] = live
    ? [
        ["home", "Home"],
        ["calls", "Calls"],
        ["intelligence", "Intelligence"],
        ["development", "Coaching"],
        ["reports", "Reports"],
      ]
    : demoDestinations;
  const sourceDays = location.days ?? (live ? 60 : 30);
  const sourceRep = location.repId ?? null;
  const askTrigger = useRef<HTMLButtonElement>(null),
    content = useRef<HTMLElement>(null),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canonical = canonicalViews.find((v) => v.id === location.node),
    effectiveLocation = canonical
      ? {
          area: canonical.area as Destination,
          view: canonical.view ?? undefined,
          id: canonical.targetId ?? location.id,
          node: location.node,
        }
      : location;
  const callView = useRef<CallViewMemory | null>(null);
  const scrollMemory = useRef<Record<string, number>>({});
  useEffect(() => {
    callView.current = null;
    scrollMemory.current = {};
  }, [service]);
  useEffect(() => {
    if (service.mode === "demo" && effectiveLocation.view?.startsWith("ask-")) setAskOpen(true);
  }, [service.mode, effectiveLocation.view]);
  const go = useCallback(
    (
      area: Destination,
      view?: string,
      id?: string,
      scope?: Pick<LocationState, "repId" | "behavior" | "days">,
    ) => {
      setAccount(false);
      setNotifications(false);
      scrollMemory.current[effectiveLocation.area] = content.current?.scrollTop ?? 0;
      onNavigate({
        area,
        view,
        id,
        ...(live
          ? {
              days: sourceDays,
              repId: sourceRep ?? undefined,
              behavior:
                ["call", "calls"].includes(area) && ["call", "calls"].includes(location.area)
                  ? location.behavior
                  : undefined,
              ...scope,
            }
          : {}),
      });
    },
    [
      onNavigate,
      effectiveLocation.area,
      live,
      sourceDays,
      sourceRep,
      location.area,
      location.behavior,
    ],
  );
  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 6000);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    if (service.mode === "live" && service.context) {
      setData(emptyWorkspace());
      setError("");
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    setError("");
    setData(emptyWorkspace());
    void service
      .load(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : "Workspace could not load.");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [service, revision]);
  useEffect(() => {
    content.current?.focus({ preventScroll: true });
    content.current?.scrollTo(0, scrollMemory.current[effectiveLocation.area] ?? 0);
  }, [effectiveLocation.area, effectiveLocation.view, effectiveLocation.id]);
  const closeAsk = useCallback(() => {
    setAskOpen(false);
    askTrigger.current?.focus();
  }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAskOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setAskOpen(false);
        setAccount(false);
        setNotifications(false);
        askTrigger.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const area = effectiveLocation.area,
    entry = area === "access" || area === "onboarding",
    stateDestination: Destination | null =
      area !== "states"
        ? null
        : ["empty", "first-use", "limited", "developing", "skeleton", "stale", "success"].includes(
              effectiveLocation.view ?? "",
            )
          ? "home"
          : [
                "loading",
                "processing",
                "no-results",
                "error",
                "source",
                "transcript",
                "outcome",
                "disabled",
                "undo",
                "disputed",
              ].includes(effectiveLocation.view ?? "")
            ? "calls"
            : ["conflicting", "periods", "permission", "retry"].includes(
                  effectiveLocation.view ?? "",
                )
              ? "intelligence"
              : effectiveLocation.view === "confirmation"
                ? "reports"
                : null,
    active: Destination | null =
      area === "states"
        ? stateDestination
        : area === "call"
          ? "calls"
          : area === "report"
            ? "reports"
            : live && ["people", "prospects", "knowledge", "intelligence"].includes(area)
              ? "intelligence"
              : !live && ["people", "prospects", "knowledge", "development"].includes(area)
                ? "intelligence"
                : primaryDestinations.some(([key]) => key === area)
                  ? area
                  : null;
  const title =
    live && area === "development"
      ? "Coaching"
      : area === "admin"
        ? "Settings"
        : area === "states"
          ? stateDestination === "home"
            ? "Team intelligence"
            : stateDestination === "calls"
              ? "Calls"
              : stateDestination === "reports"
                ? "Reports"
                : stateDestination === "intelligence"
                  ? "Intelligence"
                  : "Settings"
          : area === "home"
            ? role === "manager"
              ? "Team intelligence"
              : "My intelligence"
            : area === "call"
              ? "Calls"
              : area === "report"
                ? "Reports"
                : ["people", "prospects", "knowledge"].includes(area)
                  ? "Intelligence"
                  : area.charAt(0).toUpperCase() + area.slice(1);
  const Page =
    {
      home: Home,
      calls: Calls,
      call: CallAnalysis,
      intelligence: Behavioral,
      people: People,
      prospects: Prospects,
      knowledge: Knowledge,
      reports: Reports,
      report: ReportReader,
      development: Development,
      admin: Administration,
      states: SystemStates,
      access: Access,
      onboarding: Onboarding,
      index: ViewIndex,
    }[area] ?? Home;
  return (
    <WorkspaceContext.Provider
      value={{
        data,
        role,
        service,
        location: effectiveLocation,
        go,
        notify,
        reload: () => setRevision((v) => v + 1),
        setData,
        personalId,
        callView,
        sourceFilter: {
          days: sourceDays,
          repId: sourceRep,
          setDays: (days) => onNavigate({ ...location, days }),
          setRepId: (id) => onNavigate({ ...location, repId: id ?? undefined }),
        },
      }}
    >
      <WorkspaceQueryBoundary
        key={`${service.mode}:${service.context?.organizationId ?? "demo"}:${service.context?.userId ?? ""}:${service.context?.manager ?? false}:${service.context?.representativeId ?? ""}`}
      >
        <div
          className={`b2-root bylda-atrium${live ? " b2-live" : ""}${entry ? " b2-entry-root" : ""}${
            area === "access" ? " bylda-atrium-access" : ""
          }`}
          data-area={area}
          data-compact={compact}
          data-mode={service.mode}
          data-ready={!loading}
        >
          <a className="b2-skip" href="#b2-main">
            Skip to content
          </a>
          {service.mode === "demo" && (
            <div className="b2-demo-label">Illustrative demo · no backend writes</div>
          )}
          {entry ? (
            <main id="b2-main" ref={content} tabIndex={-1}>
              <Page />
            </main>
          ) : (
            <>
              <div className="b2-shell">
                <header className="b2-context">
                  {live ? (
                    <>
                      <button
                        className="ph-collapse"
                        aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
                        onClick={() => setCompact(!compact)}
                      >
                        <PanelLeft size={18} />
                      </button>
                      <Wordmark />
                      <strong className="ph-title">{title}</strong>
                    </>
                  ) : (
                    <>
                      <strong className="b2-wordmark">
                        <img src="/phantom.svg" alt="" width={20} height={20} />
                        Bylda
                      </strong>
                      <span className="b2-context-rule" />
                      <strong>{title}</strong>
                      <span className="b2-meta b2-context-meta">
                        {service.mode === "demo"
                          ? area === "admin"
                            ? "Northline · illustrative organization"
                            : area === "development" || area === "knowledge"
                              ? "Northline · illustrative workspace"
                              : area === "states"
                                ? "Illustrative review specimen"
                                : area === "call"
                                  ? (data.conversations.find((c) => c.id === effectiveLocation.id)
                                      ?.representative ?? "Authorized conversation")
                                  : area === "report"
                                    ? (data.reports.find((r) => r.id === effectiveLocation.id)
                                        ?.period.label ?? "Dated publication")
                                    : role === "manager"
                                      ? "142 analyzed conversations · 8 representatives"
                                      : "Jordan Richards · 24 analyzed conversations"
                          : (workspaceName ?? "Workspace")}
                      </span>
                    </>
                  )}
                  <span className="b2-spacer" />
                  {live && area === "reports" && (
                    <button
                      className="b2-link b2-header-links"
                      onClick={() => go("reports", "settings")}
                    >
                      Report settings <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {service.mode === "live" &&
                    ["home", "intelligence", "prospects"].includes(area) && (
                      <WorkspaceScopeControls />
                    )}
                  <button
                    className="b2-notification-trigger"
                    aria-label="Notifications"
                    onClick={() => setNotifications(true)}
                  >
                    <Bell size={18} aria-hidden />
                  </button>
                  <button
                    className="b2-avatar"
                    aria-label="Account menu"
                    onClick={() => setAccount(true)}
                  >
                    {service.mode === "demo" ? (role === "manager" ? "TB" : "JR") : "Me"}
                  </button>
                </header>
                <main id="b2-main" ref={content} tabIndex={-1} className="b2-surface">
                  {loading ? (
                    <div className="b2-skeleton" aria-busy="true" role="status">
                      <p>Loading…</p>
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : error ? (
                    <Empty
                      title="Workspace could not load"
                      action={
                        <Action onClick={() => setRevision((v) => v + 1)}>Retry connection</Action>
                      }
                    >
                      {error}
                    </Empty>
                  ) : children ? (
                    children
                  ) : service.mode === "live" && service.context ? (
                    <LiveWorkspacePage
                      key={`${area}:${effectiveLocation.view ?? ""}:${effectiveLocation.id ?? ""}`}
                    />
                  ) : canonical && !canonical.referenceRetrieved ? (
                    <Empty
                      title="This canonical view is blocked"
                      action={<Go area="index">Return to coverage index</Go>}
                    >
                      The Figma seat’s tool-call limit blocked detailed design inspection of{" "}
                      {canonical.name} ({canonical.id}). This exact state has not been implemented
                      or visually verified.
                    </Empty>
                  ) : (
                    <Page
                      key={`${area}:${effectiveLocation.view ?? ""}:${effectiveLocation.id ?? ""}`}
                    />
                  )}
                </main>
              </div>
              <div className={live ? "ph-rail" : "contents"}>
                {live && (
                  <>
                    <button className="ph-logo" aria-label="Bylda home" onClick={() => go("home")}>
                      <Wordmark />
                    </button>
                    <span className="ph-nav-label">Workspace</span>
                  </>
                )}
                <nav
                  className={live ? "ph-nav" : "b2-dock"}
                  aria-label="Primary destinations"
                  onKeyDown={(e) => {
                    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
                      return;
                    const buttons = Array.from(
                        e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
                      ),
                      index = buttons.indexOf(document.activeElement as HTMLButtonElement),
                      next =
                        (index +
                          (["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1) +
                          buttons.length) %
                        buttons.length;
                    e.preventDefault();
                    buttons[next]?.focus();
                  }}
                >
                  {primaryDestinations.map(([key, label]) => {
                    return (
                      <button
                        key={key}
                        title={label}
                        aria-label={label}
                        aria-current={active === key ? "page" : undefined}
                        tabIndex={
                          live || active === key || (active === null && key === "home") ? 0 : -1
                        }
                        onClick={() => go(key, undefined, undefined, { behavior: undefined })}
                      >
                        {live ? (
                          <AreaIcon area={key} />
                        ) : (
                          <span className="b2-dock-icon" aria-hidden="true">
                            {key === "development" ? (
                              <img src="/figma/nav-coaching.svg" width="17" height="17" alt="" />
                            ) : (
                              <DockIcon destination={key} selected={key === active} />
                            )}
                          </span>
                        )}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </nav>
                <button
                  ref={askTrigger}
                  className={live ? "ph-ask" : "b2-ask-bar"}
                  aria-expanded={askOpen}
                  aria-label={live ? "Ask Bylda" : "Search or Ask Bylda"}
                  title="Ask Bylda"
                  onClick={() => setAskOpen((v) => !v)}
                >
                  {live ? (
                    <>
                      <Sparkles size={18} />
                      <span>Ask Bylda</span>
                    </>
                  ) : (
                    <span className="b2-ask-label">
                      <img src="/figma/master-search.svg" alt="" />
                      Search or Ask Bylda…
                    </span>
                  )}
                  <kbd>⌘ K</kbd>
                </button>
                {live && (
                  <button
                    className="ph-settings"
                    title="Workspace settings"
                    aria-label="Workspace settings"
                    onClick={() => go("admin")}
                  >
                    <Settings2 size={19} />
                    <span>Settings</span>
                  </button>
                )}
                {live && (
                  <button
                    className="ph-workspace"
                    aria-label="Workspace account"
                    onClick={() => setAccount(true)}
                  >
                    <span>{(workspaceName || "W").slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong>{workspaceName || "Workspace"}</strong>
                      {role === "manager" ? "Manager" : "Representative"}
                    </div>
                  </button>
                )}
              </div>
            </>
          )}
          {askOpen && (
            <Ask
              onClose={closeAsk}
              scenario={
                effectiveLocation.view?.startsWith("ask-") ? effectiveLocation.view : undefined
              }
            />
          )}
          <Modal
            title="Account"
            description="Workspace navigation and account settings."
            open={account}
            onClose={() => setAccount(false)}
          >
            <div className="b2-account-links">
              {service.mode === "live" && service.context && (
                <>
                  <WorkspacePicker />
                  <LiveInvitations />
                </>
              )}
              {role === "manager" && <Go area="admin">Organization settings</Go>}
              <Go area="development">Coaching</Go>
              <a href="/app/settings" className="b2-link">
                Account and security ›
              </a>
              {service.mode === "demo" && (
                <>
                  <Go area="index">Canonical coverage index</Go>
                  <Go area="access">Access flow</Go>
                  <Go area="onboarding">Onboarding flow</Go>
                  <Go area="states">System states</Go>
                </>
              )}
              {onSignOut ? (
                <Action
                  disabled={signingOut}
                  onClick={() => {
                    setSigningOut(true);
                    void onSignOut().finally(() => setSigningOut(false));
                  }}
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </Action>
              ) : (
                <a href="/auth/sign-in" className="b2-link">
                  Existing secure sign-in ›
                </a>
              )}
            </div>
          </Modal>
          <Modal
            title="Notifications"
            description="Current evidence and development notifications."
            open={notifications}
            onClose={() => setNotifications(false)}
          >
            {service.mode === "demo" ? (
              <>
                <p>Clarification before response: below your watch level since Nov 23.</p>
                <Go area="development">Review objective</Go>
                <Notice>Illustrative notification. No notification was marked as read.</Notice>
              </>
            ) : service.context ? (
              <LiveNotifications />
            ) : (
              <Empty title="Workspace identity is unavailable" />
            )}
          </Modal>
          {toast && (
            <div className="b2-toast" role="status">
              {toast}
            </div>
          )}
        </div>
      </WorkspaceQueryBoundary>
    </WorkspaceContext.Provider>
  );
}
function ViewIndex() {
  const [q, setQ] = useState(""),
    [group, setGroup] = useState("");
  const groups = [...new Set(canonicalViews.map((v) => v.section))];
  return (
    <>
      <h1>Canonical product coverage</h1>
      <Notice>
        Detailed references were retrieved for all 202 canonical views. Approved static assets
        remain unavailable. Component presence is not visual or functional acceptance.
      </Notice>
      <div className="b2-toolbar">
        <input
          type="search"
          aria-label="Search canonical views"
          placeholder="Search views or node IDs…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label="Product section"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">All sections</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <div className="b2-table-scroll">
        <table>
          <thead>
            <tr>
              <th>Figma node</th>
              <th>Canonical view</th>
              <th>Design context</th>
              <th>Implementation</th>
            </tr>
          </thead>
          <tbody>
            {canonicalViews
              .filter(
                (v) =>
                  (!group || v.section === group) &&
                  `${v.id} ${v.name}`.toLowerCase().includes(q.toLowerCase()),
              )
              .map((v) => (
                <tr key={v.id}>
                  <td>
                    <a
                      href={`https://www.figma.com/design/JuALXH2nM1vIr3FIMiF5je?node-id=${v.id.replace(":", "-")}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {v.id}
                    </a>
                  </td>
                  <th>{v.name}</th>
                  <td>{v.referenceRetrieved ? "Retrieved" : "Blocked by tool limit"}</td>
                  <td>{v.status}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
