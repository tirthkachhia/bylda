import { useEffect, useState, type ReactNode } from "react";
import { loadObjectives } from "@/lib/bylda-v2/development-service";
import { nextFocus, focusTask } from "@/lib/bylda-v2/focus-review";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "../context";
import { Action, Empty, Go, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { LiveCalls, LiveCallReview } from "./LiveCalls";
import { LiveHome } from "./LiveHome";
import { LiveProspects } from "./LiveIntelligence";
import { LivePeople } from "./LivePeople";
import { LiveBehavioral } from "./LiveBehavioral";

import { LiveReports, LiveReportReader } from "./LiveReports";
import { LiveDevelopment } from "./LiveDevelopment";
import { LiveKnowledgeLibrary } from "./LiveKnowledge";
import { LiveTeamReportReader } from "./LiveTeamReports";
import { organizationMembersQuery, integrationsQuery, subscriptionQuery } from "@/lib/queries";
import { FeatureSettings } from "@/components/app/coaching/FeatureSettings";
import { WorkspaceTeams } from "@/components/app/coaching/WorkspaceTeams";
import { DeliveryChannels } from "@/components/app/coaching/DeliveryChannels";

/** Separate cache lifetime per authorized V2 workspace; never display a previous identity's rows. */
export function WorkspaceQueryBoundary({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15000 } } }),
  );
  useEffect(() => () => client.clear(), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
export function LiveWorkspacePage() {
  const { location, service } = useWorkspace();
  if (
    !service.context?.organizationId ||
    !service.context.userId ||
    (!service.context.manager && !service.context.representativeId)
  )
    return (
      <Empty title="You don’t have access to this workspace. Ask your manager for an invite." />
    );
  switch (location.area) {
    case "home":
      return <LiveHome />;
    case "calls":
      return <LiveCalls />;
    case "call":
      return <LiveCallReview />;
    case "intelligence":
      return <LiveBehavioral />;
    case "people":
      return <LivePeople />;
    case "prospects":
      return <LiveProspects />;
    case "reports":
      return <LiveReports />;
    case "report":
      return location.view === "team" ? <LiveTeamReportReader /> : <LiveReportReader />;
    case "knowledge":
      return <LiveKnowledgeLibrary />;
    case "development":
      return <LiveDevelopment />;
    case "admin":
      return <LiveAdministration />;
    default:
      return (
        <Empty
          title="This route is not available in the live workspace"
          action={<Go area="home">Home</Go>}
        />
      );
  }
}
function LiveAdministration() {
  const { service, location, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [tab, setTab] = useState(
    (
      {
        team: "Teams",
        roles: "Teams",
        "member-access": "Teams",
        "audit-log": "Audit",
        billing: "Billing",
        integrations: "Sources",
        "integration-detail": "Sources",
        "data-controls": "Privacy",
        notifications: "Notifications",
      } as Record<string, string>
    )[location.view ?? ""] ?? (c.manager || location.view ? "Preferences" : "Account"),
  );
  return (
    <>
      <h1>Workspace settings</h1>
      <Tabs
        items={
          c.manager
            ? [
                "Preferences",
                "Teams",
                "Sources",
                "Notifications",
                "Audit",
                "Privacy",
                "Billing",
                "Delivery",
              ]
            : ["Notifications", "Account"]
        }
        value={tab}
        onChange={setTab}
      />
      {!c.manager && !["Notifications", "Account"].includes(tab) ? (
        <Empty title="Manager access is required" />
      ) : tab === "Teams" ? (
        <>
          <WorkspaceTeams
            onRemoved={(id) => {
              if (sourceFilter?.repId === id) sourceFilter.setRepId(null);
            }}
          />
          <MemberRoster />
        </>
      ) : tab === "Sources" ? (
        <SourceHealth />
      ) : tab === "Billing" ? (
        <BillingStatus />
      ) : tab === "Delivery" ? (
        <DeliveryChannels />
      ) : tab === "Account" ? (
        <a className="b2-link" href="/app/settings">
          Open account and security
        </a>
      ) : (
        <FeatureSettings
          tab={
            (
              {
                Preferences: "analysis",
                Notifications: "notifications",
                Audit: "audit",
                Privacy: "privacy",
              } as Record<string, string>
            )[tab] ?? "analysis"
          }
        />
      )}
    </>
  );
}
function MemberRoster() {
  const { service } = useWorkspace(),
    c = service.context!,
    q = useQuery(organizationMembersQuery(c.organizationId));
  return (
    <Section title="Server-granted workspace roles">
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <div className="b2-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.map((m) => (
                <tr key={m.user_id}>
                  <th>{m.full_name ?? m.email ?? m.user_id}</th>
                  <td>{m.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <a className="b2-link" href="/app/settings?tab=team">
          Manage members in account settings
        </a>
      </QueryState>
    </Section>
  );
}
function SourceHealth() {
  const { service } = useWorkspace(),
    c = service.context!,
    q = useQuery(integrationsQuery(c.userId));
  return (
    <Section title="Connected source status">
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!q.data?.length ? (
          <Empty title="No connected sources" />
        ) : (
          q.data.map((x) => (
            <article className="b2-card" key={x.integration_key}>
              <h3>{x.integration_key}</h3>
              <p>Status: {x.status ?? "unknown"}</p>
              <p>
                Last update:{" "}
                {x.updated_at ? new Date(x.updated_at).toLocaleString() : "unavailable"}
              </p>
            </article>
          ))
        )}
        <a className="b2-link" href="/app/integrations">
          Manage source permissions and reconnect
        </a>
      </QueryState>
    </Section>
  );
}
function BillingStatus() {
  const { service } = useWorkspace(),
    c = service.context!,
    q = useQuery(subscriptionQuery(c.organizationId));
  return (
    <Section title="Subscription">
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <p>
          {q.data
            ? `Plan: ${q.data.plan} · status: ${q.data.status}`
            : "No saved subscription is available."}
        </p>
        <a className="b2-link" href="/app/settings?tab=plan">
          Open billing and invoices
        </a>
      </QueryState>
    </Section>
  );
}
function PersonalUpdates({ org, rep }: { org: string; rep: string }) {
  const q = useInfiniteQuery({
    queryKey: ["v2-objectives", org, "personal", rep],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => loadObjectives(org, pageParam, signal),
    getNextPageParam: () => undefined,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });
  const current = nextFocus(q.data?.pages.flat() ?? [], rep);
  return (
    <>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {current && (
          <section className="grid gap-1">
            <h3>{current.title}</h3>
            <p>{focusTask(current, Date.now()).title}</p>
            <Go area="development" view="focus" id={current.id}>
              Open coaching
            </Go>
          </section>
        )}
      </QueryState>
      <Go area="reports">View my reports</Go>
    </>
  );
}
export function LiveNotifications() {
  const { service } = useWorkspace(),
    c = service.context,
    qc = useQueryClient();
  const q = useQuery({
    queryKey: ["v2-notifications", c?.userId, c?.organizationId],
    enabled: !!c,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      if (!c) throw new Error("Sign in to read notifications.");
      const { data, error } = await supabase
        .from("notifications")
        .select("id,type,message,read,created_at")
        .eq("user_id", c.userId)
        // The generated notification types predate the workspace column.
        .filter("organization_id", "eq", c.organizationId)
        .order("created_at", { ascending: false })
        .limit(30)
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      {c && !c.manager && c.representativeId && (
        <PersonalUpdates org={c.organizationId} rep={c.representativeId} />
      )}
      {!q.data?.length ? (
        c?.manager ? (
          <Empty title="No workspace notifications" />
        ) : (
          <p className="b2-meta">No other workspace notifications.</p>
        )
      ) : (
        q.data.map((x) => {
          const status = x.read ? "Read" : "Unread";
          const title = x.type?.replaceAll("_", " ") || "Notification";
          return (
            <article key={x.id} aria-label={`${status} · ${title}`}>
              <h3>{title}</h3>
              <p>{x.message}</p>
              <p className="b2-meta">
                {x.read ? status : <strong>{status}</strong>} ·{" "}
                {new Date(x.created_at).toLocaleString()}
              </p>
            </article>
          );
        })
      )}
      <Action
        onClick={() => {
          void q.refetch();
          if (c && !c.manager)
            void qc.invalidateQueries({ queryKey: ["v2-objectives", c.organizationId] });
        }}
      >
        Refresh
      </Action>
    </QueryState>
  );
}
