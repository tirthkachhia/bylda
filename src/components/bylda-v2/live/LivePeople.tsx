import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { IntelligenceNav } from "../Intelligence";
import { Action, Field, Go, Modal, Notice, Section } from "../primitives";
import { FingerprintView, Position } from "../visualizations";
import { QueryState } from "./QueryState";
import { CanonicalPatterns } from "./PatternGroups";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { repsQuery } from "@/lib/queries";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { behaviorKeys, behaviorLabels } from "@/lib/bylda-v2/types";

export function LivePeople() {
  const { service, location, sourceFilter, go } = useWorkspace(),
    c = service.context!;
  const reps = useQuery(repsQuery(c.organizationId));
  const people = (reps.data ?? []).filter((rep) => c.manager || rep.id === c.representativeId);
  const person = people.find((rep) => rep.id === (location.id ?? sourceFilter?.repId)) ?? people[0];
  const roster = c.manager && !location.id && location.view !== "compare";
  const [localDays, setLocalDays] = useState(60),
    [compare, setCompare] = useState(location.view === "compare"),
    [adding, setAdding] = useState(false),
    [otherId, setOtherId] = useState(""),
    [sources, setSources] = useState(false);
  const days = sourceFilter?.days ?? localDays,
    setDays = sourceFilter?.setDays ?? setLocalDays;
  const rosterMetrics = useQuery({
    ...canonicalExplorerQuery(c.organizationId, { days, repId: sourceFilter?.repId }),
    enabled: roster,
  });
  const others = people.filter((rep) => rep.id !== person?.id),
    other = others.find((rep) => rep.id === otherId) ?? others[0];
  const profile = useQuery({
    ...landscapeQuery(c.organizationId, person?.id ?? null, days),
    enabled: !!person && (!roster || compare),
  });
  const profileRows = [...(profile.data ?? [])].sort(
    (a, b) => behaviorKeys.indexOf(a.behavior) - behaviorKeys.indexOf(b.behavior),
  );
  const team = useQuery({
    ...landscapeQuery(c.organizationId, null, days),
    enabled: c.manager && !roster,
  });
  const comparison = useQuery({
    ...landscapeQuery(c.organizationId, other?.id ?? null, days),
    enabled: c.manager && compare && !!other,
  });
  const evidence = useQuery({
    ...canonicalExplorerQuery(c.organizationId, { days, repId: person?.id }),
    enabled: !!person && !roster,
  });
  const finding =
    evidence.data?.rows.find(
      (row) => row.behavior === "clarification" && row.current.eligible > 0,
    ) ?? evidence.data?.rows.find((row) => row.current.eligible > 0);
  const example = finding?.examples[0];
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar b2-profile-toolbar">
        {!roster && (
          <select
            aria-label="Representative profile"
            value={person?.id ?? ""}
            onChange={(event) => go("people", "dossier", event.target.value)}
          >
            {people.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Profile source period"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          {[30, 60, 90].map((value) => (
            <option key={value} value={value}>
              Last {value} days
            </option>
          ))}
        </select>
        <span className="b2-spacer" />
        {c.manager && (
          <>
            <Action onClick={() => setAdding(true)}>Add representative</Action>
            <Action disabled={!person || !others.length} onClick={() => setCompare(true)}>
              Compare representatives
            </Action>
          </>
        )}
        <Go area="development" view="assignments">
          Coaching history
        </Go>
      </div>
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        {!person ? (
          <Notice>
            No representative is available in this workspace. Add a representative to assign
            recordings.
          </Notice>
        ) : roster ? (
          <QueryState
            pending={rosterMetrics.isPending}
            error={rosterMetrics.error}
            retry={rosterMetrics.refetch}
          >
            <Section title="Representatives" meta="observed / eligible opportunities">
              <div className="b2-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Representative</th>
                      {behaviorKeys.map((key) => (
                        <th key={key}>
                          <span className="b2-behavior-label">{behaviorLabels[key]}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {people
                      .filter((rep) => !sourceFilter?.repId || rep.id === sourceFilter.repId)
                      .map((rep) => (
                        <tr key={rep.id}>
                          <th>
                            <Go area="people" view="dossier" id={rep.id}>
                              {rep.name}
                            </Go>
                          </th>
                          {behaviorKeys.map((key) => {
                            const sample = rosterMetrics.data?.rows
                              .find((row) => row.behavior === key)
                              ?.spread.find((row) => row.rep_id === rep.id);
                            return (
                              <td key={key} className="b2-count">
                                {sample?.eligible ? `${sample.observed}/${sample.eligible}` : "—"}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <p className="b2-meta">
                Open a representative’s profile to see the source calls and period comparison.
              </p>
            </Section>
          </QueryState>
        ) : (
          <div className="b2-dossier-layout">
            <div>
              <QueryState pending={profile.isPending} error={profile.error} retry={profile.refetch}>
                <div className="b2-profile-hero">
                  <FingerprintView values={landscapeFingerprint(profile.data)} />
                  <div>
                    <h1>{person.name}</h1>
                    <p className="b2-meta">
                      Observed behaviors, not personality · longer segment = more frequent
                    </p>
                  </div>
                </div>
                <Section
                  title="Behavioral profile"
                  meta="filled point = rep · vertical mark = team"
                >
                  <div className="b2-profile-measures">
                    {profileRows.map((row) => {
                      const baseline = team.data?.find(
                        (sample) => sample.behavior === row.behavior,
                      )?.current;
                      return (
                        <div key={row.behavior} data-behavior={row.behavior}>
                          <span>{row.label}</span>
                          <Position
                            value={row.current.rateAvailable ? row.current : null}
                            color={row.behavior}
                            comparison={
                              c.manager && baseline?.rateAvailable && baseline.eligible > 0
                                ? baseline.observed / baseline.eligible
                                : undefined
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </Section>
                <Section title="Progression" meta="previous → current · disjoint periods">
                  <div className="b2-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Behavior</th>
                          <th>Previous → current observations</th>
                          <th>Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {profileRows.map((row) => (
                          <tr key={row.behavior}>
                            <th>{row.label}</th>
                            <td className="b2-count">
                              {row.previous.eligible
                                ? `${row.previous.observed}/${row.previous.eligible}`
                                : "Not measured"}{" "}
                              →{" "}
                              {row.current.eligible
                                ? `${row.current.observed}/${row.current.eligible}`
                                : "Not measured"}
                            </td>
                            <td className="b2-count">
                              {row.comparable
                                ? `${Math.round(100 * (row.current.observed / row.current.eligible - row.previous.observed / row.previous.eligible))}pp`
                                : "Not comparable"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="b2-meta">
                    A change requires sufficient evidence under the same rule and observed cohort in
                    both periods. Frequency does not rank representatives.
                  </p>
                </Section>
              </QueryState>
            </div>
            <aside
              className="b2-inspector b2-profile-inspector"
              aria-label="Representative source finding"
            >
              <QueryState
                pending={evidence.isPending}
                error={evidence.error}
                retry={evidence.refetch}
              >
                <p className="b2-meta">
                  Finding · {finding ? behaviorLabels[finding.behavior] : "source evidence"}
                </p>
                <p>
                  {finding
                    ? `${person.name}: ${finding.current.observed} of ${finding.current.eligible} eligible opportunities (${((100 * finding.current.observed) / finding.current.eligible).toFixed(1)}%).`
                    : "No eligible canonical evidence in this source period."}
                </p>
                <h3>Evidence · source conversation</h3>
                {example ? (
                  <>
                    <button
                      className="b2-link"
                      onClick={() =>
                        go("call", `canonical:${example.run_id}:${example.anchor}`, example.id)
                      }
                    >
                      {example.title} ›
                    </button>
                    <p>{example.opportunity}</p>
                  </>
                ) : (
                  <p className="b2-meta">
                    Inspect retained conversations, including eligible non-occurrences.
                  </p>
                )}
                <h3>Confidence · source sample</h3>
                <p>
                  {finding
                    ? `${finding.current.calls} source calls. ${finding.recurring ? "Recurring occurrences are supported across at least three conversations." : "This sample does not establish a recurring pattern."}`
                    : "Missing eligibility is not a measured zero."}
                </p>
                <h3>Source coverage</h3>
                <p>
                  {evidence.data?.eligibleCalls ?? 0} calls with eligible evidence out of{" "}
                  {evidence.data?.totalCalls ?? 0} matching calls.
                </p>
                <button className="b2-link" onClick={() => setSources((value) => !value)}>
                  Supporting conversations ›
                </button>
                <div className="b2-actions">
                  <Go area="development" view="create">
                    Plan coaching
                  </Go>
                  <Go area="reports">Open reports</Go>
                </div>
              </QueryState>
            </aside>
          </div>
        )}
      </QueryState>
      {sources && person && <CanonicalPatterns repId={person.id} />}
      <Modal
        title="Add representative"
        description="Create a representative to assign recordings. An email invitation is optional and separate."
        open={adding && c.manager}
        onClose={() => setAdding(false)}
      >
        <AddRepresentative
          organizationId={c.organizationId}
          userId={c.userId}
          onCreated={(rep) => {
            setAdding(false);
            go("people", "dossier", rep.id);
          }}
        />
      </Modal>
      <Modal
        title="Compare representatives"
        description="Same-period authorized observations. Frequency is not a performance score."
        open={compare && c.manager}
        onClose={() => setCompare(false)}
      >
        <Field label="Compare with">
          <select value={other?.id ?? ""} onChange={(event) => setOtherId(event.target.value)}>
            {others.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="b2-two-columns">
          {[
            { person, query: profile },
            { person: other, query: comparison },
          ].map(({ person: rep, query }) => (
            <Section
              key={rep?.id ?? "missing"}
              title={rep?.name ?? "Choose another representative"}
            >
              <QueryState
                pending={query.isPending && !!rep}
                error={query.error}
                retry={query.refetch}
              >
                <FingerprintView values={landscapeFingerprint(query.data)} />
              </QueryState>
            </Section>
          ))}
        </div>
      </Modal>
    </>
  );
}
