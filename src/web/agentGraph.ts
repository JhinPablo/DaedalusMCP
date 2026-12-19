import {
  currentVersion,
  type AgentRun,
  type Session,
  type Workspace,
} from "../shared/model";

export type AgentNodeId = "planner" | "builder" | "reviewer";

export interface AgentNodeView {
  id: AgentNodeId;
  label: string;
  markId: string;
  markLabel: string;
  statusLabel: string;
  active: boolean;
  needsUser: boolean;
  chips: string[];
  runId?: string;
}

export interface HandoffView {
  id: string;
  from: AgentNodeId;
  to: AgentNodeId;
  fromLabel: string;
  toLabel: string;
  passed: string[];
  warnings: string[];
}

export interface AgentGraphView {
  nodes: AgentNodeView[];
  /** Enlace activo: hacia el agente que está corriendo. */
  activeEdge?: { from: AgentNodeId; to: AgentNodeId };
  handoffs: HandoffView[];
}

const LABELS: Record<AgentNodeId, string> = {
  planner: "Planner",
  builder: "Builder",
  reviewer: "Reviewer",
};
const KIND: Record<AgentNodeId, AgentRun["kind"]> = {
  planner: "planning",
  builder: "task",
  reviewer: "review",
};
const ACTIVE = new Set(["queued", "running", "waiting_permission"]);

function latestRun(runs: AgentRun[], kind: AgentRun["kind"]): AgentRun | undefined {
  return runs.filter((r) => r.kind === kind).at(-1);
}

function shortDigest(d?: string) {
  return d ? d.slice(0, 8) : "—";
}

function testChips(run?: AgentRun): string[] {
  if (!run?.output) return [];
  const hits = run.output
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /(test|prueba|vitest|pass|passed|typecheck|build)/i.test(l))
    .slice(0, 2)
    .map((l) => (l.length > 80 ? l.slice(0, 79) + "…" : l));
  return hits;
}

function summary(run?: AgentRun): string | undefined {
  const t = run?.output?.replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  return t.length > 160 ? t.slice(0, 159) + "…" : t;
}

export function buildAgentGraph(state: Workspace, session: Session): AgentGraphView {
  const runs = (state.runs ?? []).filter((r) => r.sessionId === session.id);
  const runById = new Map(runs.map((r) => [r.id, r]));
  const pendingPermissions = (state.permissions ?? []).filter(
    (p) => !p.decision && runById.has(p.runId),
  );
  const v = currentVersion(session);
  const approved = (milestone: "approach" | "execution") =>
    !!v &&
    session.approvals.some(
      (a) => a.milestone === milestone && a.version === v.version && a.digest === v.digest && a.decision === "approved",
    );
  const approvalPending =
    (session.phase === "approach" && !approved("approach")) ||
    (session.phase === "plan" && !approved("execution"));

  const nodes: AgentNodeView[] = (Object.keys(LABELS) as AgentNodeId[]).map((id) => {
    const run = latestRun(runs, KIND[id]);
    const kindPending = pendingPermissions.some((p) => runById.get(p.runId)?.kind === KIND[id]);
    const chips: string[] = [];
    if (run?.connectorId) {
      const c = (state.connectors ?? []).find((x) => x.id === run.connectorId);
      chips.push(c?.name ?? `Conector ${run.connectorId.slice(0, 8)}`);
    }
    if (run?.branch) chips.push(`rama ${run.branch}`);
    else if (run?.worktree)
      chips.push(`worktree ${run.worktree.split(/[\\/]/).filter(Boolean).at(-1) ?? ""}`.trim());
    if (run?.model) chips.push(run.model);
    chips.push(...testChips(run));
    const active = !!run && ACTIVE.has(run.status);
    const needsUser =
      kindPending ||
      (id === "planner" && approvalPending) ||
      run?.status === "waiting_permission";
    return {
      id,
      label: LABELS[id],
      markId: `${id}:${session.id}`,
      markLabel: run?.model ?? LABELS[id],
      statusLabel: run
        ? run.status === "waiting_permission" || kindPending
          ? "Necesita a ti"
          : run.status
        : "sin ejecuciones",
      active,
      needsUser,
      chips: chips.filter(Boolean),
      ...(run ? { runId: run.id } : {}),
    };
  });

  const activeNode = nodes.find((n) => n.active);
  const order: AgentNodeId[] = ["planner", "builder", "reviewer"];
  const activeEdge =
    activeNode && order.indexOf(activeNode.id) > 0
      ? { from: order[order.indexOf(activeNode.id) - 1], to: activeNode.id }
      : activeNode?.id === "planner"
        ? undefined
        : undefined;

  // --- Handoffs derivados de estado ---
  const planning = latestRun(runs, "planning");
  const task = latestRun(runs, "task");
  const review = latestRun(runs, "review");
  const taskRuns = runs.filter((r) => r.kind === "task");

  const h1Passed: string[] = [];
  if (v) h1Passed.push(`Propuesta v${v.version} · digest ${shortDigest(v.digest)}`);
  const approvedRun = taskRuns.find((r) => r.approvedDigest) ?? task;
  if (approvedRun?.approvedDigest)
    h1Passed.push(`Digest aprobado ${shortDigest(approvedRun.approvedDigest)}${approvedRun.approvedVersion ? ` (v${approvedRun.approvedVersion})` : ""}`);
  const planSummary = summary(planning);
  if (planSummary) h1Passed.push(planSummary);
  const h1Warnings: string[] = [];
  if (planning?.status === "uncertain") h1Warnings.push("Planeación con resultado por reconciliar: el paquete puede estar incompleto.");
  if (pendingPermissions.some((p) => runById.get(p.runId)?.kind === "planning"))
    h1Warnings.push("Permiso de planeación pendiente de decisión.");
  if (approvalPending) h1Warnings.push("Aprobación del propietario pendiente: el relevo no debería ejecutarse aún.");

  const h2Passed: string[] = [];
  const taskSummary = summary(task);
  if (taskSummary) h2Passed.push(taskSummary);
  if (task?.branch) h2Passed.push(`Rama ${task.branch}`);
  if (task?.changes && !/No se generaron cambios/.test(task.changes)) {
    const first = task.changes.split("\n").find((l) => l.trim());
    if (first) h2Passed.push(first.trim().length > 140 ? first.trim().slice(0, 139) + "…" : first.trim());
  }
  const h2Warnings: string[] = [];
  if (taskRuns.some((r) => r.status === "uncertain"))
    h2Warnings.push("Alguna tarea terminó con resultado por reconciliar.");
  if (taskRuns.some((r) => r.status === "waiting_permission") || pendingPermissions.some((p) => runById.get(p.runId)?.kind === "task"))
    h2Warnings.push("Permiso de construcción pendiente de decisión.");
  if (review?.output && /changes_requested|blocked|Cambios solicitados|Bloquead/i.test(review.output))
    h2Warnings.push("La revisión pidió cambios o se bloqueó: no dar por verificado.");
  if ((task?.changes ?? "").includes("truncado") || (review?.output ?? "").includes("truncado"))
    h2Warnings.push("Diff truncado: hay áreas sin verificar en el detalle disponible.");
  if (review?.status === "uncertain") h2Warnings.push("Revisión con resultado por reconciliar.");

  const normalize = (w: string[]) => (w.length ? w : ["Sin pérdidas registradas."]);
  const handoffs: HandoffView[] = [
    {
      id: "planner-builder",
      from: "planner",
      to: "builder",
      fromLabel: LABELS.planner,
      toLabel: LABELS.builder,
      passed: h1Passed.length ? h1Passed : ["Sin paquete registrado todavía."],
      warnings: planning || v ? normalize(h1Warnings) : ["Sin paquete registrado todavía."],
    },
    {
      id: "builder-reviewer",
      from: "builder",
      to: "reviewer",
      fromLabel: LABELS.builder,
      toLabel: LABELS.reviewer,
      passed: h2Passed.length ? h2Passed : ["Sin paquete registrado todavía."],
      warnings: task || review ? normalize(h2Warnings) : ["Sin paquete registrado todavía."],
    },
  ];

  return { nodes, activeEdge, handoffs };
}
