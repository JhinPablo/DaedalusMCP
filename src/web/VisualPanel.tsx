import { useMemo, useState } from "react";
import {
  ReactFlow,
  Controls,
  Handle,
  Position,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { Session, SessionVisual, VisualNode, Workspace } from "../shared/model";
import { Empty } from "./Empty";
import { AgentGraphView, AgentHandoffView, AgentSwarmView } from "./AgentViews";

type VisualFlowNode = Node<{ item: VisualNode }, "visual">;
function VisualNodeCard({ data }: NodeProps<VisualFlowNode>) {
  return (
    <div className="visual-node">
      <Handle type="target" position={Position.Left} />
      <strong>{data.item.label}</strong>
      {data.item.detail && <p>{data.item.detail}</p>}
      {data.item.group && <small>{data.item.group}</small>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { visual: VisualNodeCard };
const kindLabels = {
  concept_map: "Mapa conceptual",
  mind_map: "Mapa mental",
  architecture_diagram: "Arquitectura",
};
function layout(
  visual: SessionVisual,
): Array<{ item: VisualNode; x: number; y: number }> {
  const byId = new Map(visual.nodes.map((n) => [n.id, n]));
  if (visual.kind === "mind_map") {
    const children = new Map<string, string[]>();
    const targeted = new Set<string>();
    for (const e of visual.edges) {
      targeted.add(e.to);
      children.set(e.from, [...(children.get(e.from) ?? []), e.to]);
    }
    const roots = visual.nodes.filter((n) => !targeted.has(n.id));
    const out: Array<{ item: VisualNode; x: number; y: number }> = [];
    const seen = new Set<string>();
    const rows = new Map<number, number>();
    const visit = (id: string, depth: number) => {
      if (seen.has(id) || !byId.has(id)) return;
      seen.add(id);
      const row = rows.get(depth) ?? 0;
      rows.set(depth, row + 1);
      const item = byId.get(id)!;
      out.push({
        item,
        x: item.position?.x ?? depth * 300,
        y: item.position?.y ?? row * 150,
      });
      for (const child of children.get(id) ?? []) visit(child, depth + 1);
    };
    for (const root of roots) visit(root.id, 0);
    for (const n of visual.nodes) visit(n.id, 0);
    return out;
  }
  const groups = new Map<string, number>();
  const cols = new Map<string, number>();
  return visual.nodes.map((item) => {
    const group = item.group?.trim() || "General";
    if (!groups.has(group)) groups.set(group, groups.size);
    const row = groups.get(group)!;
    const col = cols.get(group) ?? 0;
    cols.set(group, col + 1);
    return {
      item,
      x: item.position?.x ?? col * 300,
      y: item.position?.y ?? row * 160,
    };
  });
}
export function VisualPanel({
  visuals,
  state,
  session,
  onSelectSession,
}: {
  visuals: SessionVisual[];
  state?: Workspace;
  session?: Session;
  /** Navega a una sesión (p. ej. desde Swarm); opcional para no romper mounts con solo visuals. */
  onSelectSession?: (sessionId: string) => void;
}) {
  const latest = visuals.at(-1);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  // Conmutador LOCAL Graph/Handoff (junto a selectedId; sin tocar supportPanel).
  const [viewMode, setViewMode] = useState<"payload" | "graph" | "handoff" | "swarm">(
    visuals.length ? "payload" : "graph",
  );
  const visual = visuals.find((v) => v.id === selectedId) ?? latest;
  const { nodes, edges } = useMemo(() => {
    if (!visual)
      return { nodes: [] as VisualFlowNode[], edges: [] as never[] };
    const nodes: VisualFlowNode[] = layout(visual).map(({ item, x, y }) => ({
      id: item.id,
      type: "visual",
      position: { x, y },
      data: { item },
    }));
    const ids = new Set(visual.nodes.map((n) => n.id));
    const edges = visual.edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        label: e.label,
        type: "smoothstep" as const,
        style: { stroke: "#b5bdbf", strokeWidth: 1.3 },
      }));
    return { nodes, edges };
  }, [visual]);
  const hasAgents = !!state && !!session;
  const agentSwitch = state ? (
    <div className="aui-agent-view-switch" role="group" aria-label="Modo visual de agentes">
      <button
        type="button"
        aria-pressed={viewMode === "payload"}
        className={viewMode === "payload" ? "active" : ""}
        onClick={() => setViewMode("payload")}
      >
        Visual
      </button>
      {session && (
        <>
          <button
            type="button"
            aria-pressed={viewMode === "graph"}
            className={viewMode === "graph" ? "active" : ""}
            onClick={() => setViewMode("graph")}
          >
            Graph
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "handoff"}
            className={viewMode === "handoff" ? "active" : ""}
            onClick={() => setViewMode("handoff")}
          >
            Handoff
          </button>
        </>
      )}
      <button
        type="button"
        aria-pressed={viewMode === "swarm"}
        className={viewMode === "swarm" ? "active" : ""}
        onClick={() => setViewMode("swarm")}
      >
        Swarm
      </button>
    </div>
  ) : null;
  if (state && viewMode === "swarm") {
    return (
      <div className="visual-panel">
        <div className="visual-toolbar">
          <div>
            <strong>Swarm</strong>
            <small>Flota de agentes derivada del estado</small>
          </div>
          {agentSwitch}
        </div>
        <AgentSwarmView state={state} onSelectSession={onSelectSession} />
      </div>
    );
  }
  if (hasAgents && (viewMode === "graph" || viewMode === "handoff")) {
    return (
      <div className="visual-panel">
        <div className="visual-toolbar">
          <div>
            <strong>Agentes</strong>
            <small>Graph / Handoff derivados del estado de la sesión</small>
          </div>
          {agentSwitch}
        </div>
        {viewMode === "graph" ? (
          <AgentGraphView state={state} session={session} />
        ) : (
          <AgentHandoffView state={state} session={session} />
        )}
      </div>
    );
  }
  if (!visual)
    return (
      <div className="visual-panel">
        {agentSwitch && <div className="visual-toolbar">{agentSwitch}</div>}
        <Empty title="Sin visual todavía">
          El agente puede crear uno con upsert_visual: mapa mental al explorar, mapa
          conceptual para opciones y relaciones, arquitectura al diseñar o ejecutar.
        </Empty>
      </div>
    );
  const byId = new Map(visual.nodes.map((n) => [n.id, n]));
  const updated = new Date(visual.updatedAt).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div className="visual-panel">
      <div className="visual-toolbar">
        {agentSwitch}
        <div>
          <strong>{visual.title}</strong>
          <small>
            {kindLabels[visual.kind]} · v{visual.version} · revisión{" "}
            {visual.revision} · actualizado {updated}
          </small>
        </div>
        {visuals.length > 1 && (
          <label className="visual-selector">
            Visual
            <select
              aria-label="Seleccionar visual"
              value={visual.id}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {visuals.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} · v{v.version}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="visual-canvas" role="img" aria-label={visual.title}>
        <ReactFlow
          key={visual.id + ":" + visual.revision}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.16, maxZoom: 1 }}
          minZoom={0.25}
          maxZoom={1.5}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          proOptions={{ hideAttribution: true }}
          aria-label={visual.title}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <details className="visual-outline">
        <summary>Esquema textual</summary>
        <ul>
          {visual.nodes.map((n) => (
            <li key={n.id}>
              <strong>{n.label}</strong>
              {n.group ? ` (${n.group})` : ""}
              {n.detail ? ` — ${n.detail}` : ""}
            </li>
          ))}
        </ul>
        {visual.edges.length > 0 && (
          <ul>
            {visual.edges.map((e) => (
              <li key={e.id}>
                {byId.get(e.from)?.label ?? e.from} →{" "}
                {byId.get(e.to)?.label ?? e.to}
                {e.label ? `: ${e.label}` : ""}
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
