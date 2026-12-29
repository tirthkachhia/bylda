import { AgentStatusButton } from "@/components/app/coaching/AgentRoster";
import { TeamLandscape } from "./TeamLandscape";
import { BehaviorTable } from "./LiveBehavioral";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { IntelligenceNav } from "../Intelligence";
import { Action, Field, Go, Modal, Notice } from "../primitives";
import { QueryState } from "./QueryState";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { repsQuery } from "@/lib/queries";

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
    [otherId, setOtherId] = useState("");
  const days = sourceFilter?.days ?? localDays,
    setDays = sourceFilter?.setDays ?? setLocalDays;
  const others = people.filter((rep) => rep.id !== person?.id),
    other = others.find((rep) => rep.id === otherId) ?? others[0];
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar b2-profile-toolbar">
        {!roster && (
          <select
            aria-label="Representative profile"
            value={person?.id ?? ""}
            onChange={(event) =>
              go("people", "dossier", event.target.value, { repId: event.target.value })
            }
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
          {[30, 60, 90].map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
        <span className="b2-spacer" />
        {c.manager && (
          <>
            <Action onClick={() => setAdding(true)}>Add representative</Action>
            <Action disabled={!others.length} onClick={() => setCompare(true)}>
              Compare representatives
            </Action>
          </>
        )}
      </div>
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        {roster ? (
          <TeamLandscape days={days} />
        ) : person && (!location.id || location.id === person.id) ? (
          <>
            <div className="b2-toolbar b2-person-heading">
              <h1>{person.name}</h1>
              {c.manager && (
                <AgentStatusButton
                  key={person.id}
                  org={c.organizationId}
                  rep={person}
                  onRemoved={() => go("people", undefined, undefined, { repId: undefined })}
                />
              )}
              {c.manager && (
                <button
                  className="b2-link"
                  onClick={() => go("people", undefined, undefined, { repId: undefined })}
                >
                  All representatives
                </button>
              )}
            </div>
            <BehaviorTable repId={person.id} days={days} />
            <Go area="reports">Reports</Go>
          </>
        ) : (
          <Notice>Representative unavailable.</Notice>
        )}
      </QueryState>
      <Modal
        title="Add representative"
        description="Add as many recording profiles as you need. No invitation will be sent."
        open={adding && c.manager}
        onClose={() => setAdding(false)}
      >
        <AddRepresentative
          organizationId={c.organizationId}
          userId={c.userId}
          onCancel={() => setAdding(false)}
          onCreated={(rep) => {
            setAdding(false);
            go("people", "dossier", rep.id, { repId: rep.id });
          }}
        />
      </Modal>
      <Modal
        title="Compare representatives"
        description="Done out of total chances in the same period."
        open={compare && c.manager}
        onClose={() => setCompare(false)}
      >
        <Field label="Compare with">
          <select value={other?.id ?? ""} onChange={(e) => setOtherId(e.target.value)}>
            {others.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="b2-two-columns b2-rep-comparison">
          {[person, other].map(
            (rep) =>
              rep && (
                <div key={rep.id}>
                  <h2>{rep.name}</h2>
                  <BehaviorTable compact repId={rep.id} days={days} />
                </div>
              ),
          )}
        </div>
      </Modal>
    </>
  );
}
