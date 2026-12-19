import { useState } from "react";
import type { Session, Workspace } from "../shared/model";
import { buildAgentGraph } from "./agentGraph";
import { AgentMark, PersonMark } from "./AgentMark";
import { DoneIcon, FileIcon, FolderIcon, WarningIcon } from "./icons";
import { Button } from "./Button";
import { buildAgentSwarm, type SwarmStatus } from "./agentSwarm";
import { Empty } from "./Empty";

function swarmBadge(status: SwarmStatus, needsYou: number) {
  if (needsYou > 0)
    return (
      <span className="aui-badge aui-badge-warning">
        <WarningIcon size={12} /> Needs you
      </span>
    );
  if (status === "completed")
    return (
      <span className="aui-badge aui-badge-done">
        <DoneIcon size={12} /> Done
      </span>
    );
  if (status === "failed" || status === "uncertain")
    return (
      <span className="aui-badge aui-badge-failed">
        <WarningIcon size={12} /> {status === "failed" ? "Failed" : "Uncertain"}
      </span>
    );
  if (status === "running" || status === "queued")
    return <span className="aui-badge aui-badge-running">{status === "running" ? "Running" : "Queued"}</span>;
  return (
    <span className="aui-badge aui-badge-warning">
      <WarningIcon size={12} /> Waiting
    </span>
  );
}

export function AgentSwarmView({
  state,
  onSelectSession,
}: {
  state: Workspace;
  onSelectSession?: (sessionId: string) => void;
}) {
  const swarm = buildAgentSwarm(state);
  if (!swarm.leads.length)
    return (
      <Empty title="Sin agentes en ejecución todavía">
        Cuando una sesión lance runs, su flota aparecerá aquí.
      </Empty>
    );
  return (
    <div className="aui-swarm" aria-label="Agent Swarm">
      <p className="aui-swarm-head">
        {swarm.totalAgents} agents / {swarm.totalSubAgents} sub-agents · {swarm.running}{" "}
        running · {swarm.needsYou} needs you
      </p>
      {swarm.leads.map((lead) => (
        <article
          key={lead.sessionId}
          className={
            "aui-swarm-lead" +
            (lead.needsYou > 0 ? " aui-swarm-lead-waiting" : "") +
            (lead.subRunning > 0 || lead.status === "running" ? " aui-swarm-lead-active" : "")
          }
        >
          <div className="aui-swarm-lead-head">
            <AgentMark
              id={lead.markId}
              label={lead.markLabel}
              working={lead.subRunning > 0 || lead.status === "running"}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>
                {lead.roleLabel} · {lead.title}
              </strong>
              <p className="aui-swarm-task">
                {lead.branch ? <FolderIcon size={14} /> : <FileIcon size={14} />}
                <span>{lead.currentTask}</span>
              </p>
              <p className="aui-swarm-meta">
                {lead.model ?? "sin modelo en el run"} · {lead.subRunning} running /{" "}
                {lead.subDone} done sub-agents
                {lead.durationLabel ? ` · ${lead.durationLabel}` : ""}
                {lead.branch ? ` · ${lead.branch}` : ""}
              </p>
            </div>
            {swarmBadge(lead.status, lead.needsYou)}
          </div>
          {!!lead.subAgents.length && (
            <div className="aui-swarm-subs">
              {lead.subAgents.map((sub) => (
                <div className="aui-swarm-sub" key={sub.runId}>
                  <AgentMark id={`${sub.model ?? "task"}:${sub.runId}`} label={sub.title} working={sub.active} size={12} />
                  <strong>{sub.title}</strong>
                  <span>{sub.status}</span>
                  {sub.model && <span className="aui-chip">{sub.model}</span>}
                  {(sub.branch ?? sub.worktreeLabel) && (
                    <span className="aui-chip">
                      <FolderIcon size={12} /> {sub.branch ?? sub.worktreeLabel}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          {onSelectSession && (
            <div className="aui-swarm-actions">
              <Button variant="ghost" size="sm" onClick={() => onSelectSession(lead.sessionId)}>
                Abrir actividad
              </Button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

export type AgentViewMode = "graph" | "handoff";

export function AgentGraphView({ state, session }: { state: Workspace; session: Session }) {
  const graph = buildAgentGraph(state, session);
  return (
    <div className="aui-agent-graph" role="group" aria-label="Graph de agentes">
      {graph.nodes.map((node, i) => (
        <div className="aui-agent-graph-step" key={node.id}>
          {i > 0 && (
            <span
              className={
                "aui-agent-graph-link" +
                (graph.activeEdge?.to === node.id ? " aui-agent-graph-link-active" : "")
              }
              aria-hidden="true"
            >
              <span className="aui-agent-graph-link-line" />
              <span className="aui-agent-graph-link-pulse" />
            </span>
          )}
          <article
            className={
              "aui-agent-node" +
              (node.needsUser ? " aui-agent-node-waiting" : "") +
              (node.active ? " aui-agent-node-active" : "")
            }
          >
            <AgentMark id={node.markId} label={node.markLabel} working={node.active} />
            <div>
              <strong>{node.label}</strong>
              <small>{node.statusLabel}</small>
              {!!node.chips.length && (
                <span className="aui-log-chips">
                  {node.chips.slice(0, 4).map((c) => (
                    <span className="aui-chip" key={c}>
                      {c}
                    </span>
                  ))}
                </span>
              )}
            </div>
            {node.needsUser && (
              <span className="aui-badge aui-badge-warning">
                <WarningIcon size={12} /> Te necesita
              </span>
            )}
            {i === 2 && (
              <span className="aui-agent-owner-note">
                <PersonMark label="Propietario" size={12} />
              </span>
            )}
          </article>
        </div>
      ))}
    </div>
  );
}

export function AgentHandoffView({ state, session }: { state: Workspace; session: Session }) {
  const graph = buildAgentGraph(state, session);
  return (
    <div className="aui-agent-handoff" role="group" aria-label="Agent Handoff">
      {graph.handoffs.map((h) => (
        <article className="aui-handoff-card" key={h.id}>
          <h3>
            <AgentMark id={`${h.from}:${session.id}`} label={h.fromLabel} />
            {h.fromLabel} <span aria-hidden="true">→</span>{" "}
            <AgentMark id={`${h.to}:${session.id}`} label={h.toLabel} />
            {h.toLabel}
          </h3>
          <p className="aui-handoff-sub">Paquete entregado</p>
          <ul>
            {h.passed.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <p className="aui-handoff-sub">Sin verificar / perdido</p>
          <ul>
            {h.warnings.map((w, i) => (
              <li
                key={i}
                className={w === "Sin pérdidas registradas." ? "" : "aui-handoff-warning"}
              >
                {w !== "Sin pérdidas registradas." && (
                  <span className="aui-badge aui-badge-warning">
                    <WarningIcon size={12} />
                  </span>
                )}{" "}
                {w}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}

export function AgentViews({ state, session }: { state: Workspace; session: Session }) {
  const [mode, setMode] = useState<AgentViewMode>("graph");
  return (
    <div className="aui-agent-views">
      <div className="aui-agent-view-switch" role="group" aria-label="Modo de agentes">
        <button
          type="button"
          aria-pressed={mode === "graph"}
          className={mode === "graph" ? "active" : ""}
          onClick={() => setMode("graph")}
        >
          Graph
        </button>
        <button
          type="button"
          aria-pressed={mode === "handoff"}
          className={mode === "handoff" ? "active" : ""}
          onClick={() => setMode("handoff")}
        >
          Handoff
        </button>
      </div>
      {mode === "graph" ? (
        <AgentGraphView state={state} session={session} />
      ) : (
        <AgentHandoffView state={state} session={session} />
      )}
    </div>
  );
}
