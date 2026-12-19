import {
  currentVersion,
  type AgentRun,
  type Session,
  type Workspace,
} from "../shared/model";
import { runLabels } from "./format";
import { orphanedRunReason } from "../shared/run-state";

export type ActivitySectionId = "plan" | "build" | "review" | "conversation";
export type ActivityEntryKind =
  | "message"
  | "run"
  | "permission"
  | "approval"
  | "event";
export type ActivityTarget = "activity" | "proposal";

export interface ActivityDiff {
  added: number;
  deleted: number;
}

export interface ActivityEntry {
  id: string;
  kind: ActivityEntryKind;
  sectionId: ActivitySectionId;
  lane: "main" | "task";
  actor: string;
  /** Id estable para AgentMark (agente o persona). */
  markId: string;
  markLabel: string;
  isPerson?: boolean;
  /** working solo cuando el run está activo (queued/running/waiting). */
  working?: boolean;
  text: string;
  at?: string;
  detail?: string;
  files?: string[];
  diff?: ActivityDiff;
  status?: string;
  runId?: string;
  permissionId?: string;
  /** Destino del botón «Revisar» (patrón Te esperan). */
  target?: ActivityTarget;
  needsUser?: boolean;
}

export interface ActivitySection {
  id: ActivitySectionId;
  title: string;
  entries: ActivityEntry[];
}

export interface ActivityLog {
  title: string;
  sessionId: string;
  sections: ActivitySection[];
  /** Entradas (sin los encabezados de sección) ordenadas por tiempo. */
  entries: ActivityEntry[];
  total: number;
}

const TITLES: Record<ActivitySectionId, string> = {
  plan: "Plan",
  build: "Build",
  review: "Review",
  conversation: "Conversación",
};
const ORDER: ActivitySectionId[] = ["plan", "build", "review", "conversation"];
const ACTIVE = new Set(["queued", "running", "waiting_permission", "uncertain"]);

const sectionOfRun = (run: AgentRun): ActivitySectionId =>
  run.kind === "planning" ? "plan" : run.kind === "review" ? "review" : "build";

const validAt = (v?: string): string | undefined =>
  v && !Number.isNaN(Date.parse(v)) ? v : undefined;

const firstLine = (s: string, max = 140) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};

/**
 * Solo si `changes` es inequívocamente un diff unificado línea a línea
 * (encabezados `diff --git`/`@@` o `+++ b/…`) se derivan ficheros y +N/−M.
 * Ante cualquier otro formato libre (p. ej. `--stat` textual) no se inventan
 * chips: el texto queda en el detalle del run.
 */
export function parseChanges(changes?: string): { files: string[]; diff?: ActivityDiff } {
  if (!changes?.trim()) return { files: [] };
  const text = changes;
  const isUnified =
    /^diff --git /m.test(text) || /^@@ /m.test(text) || /^\+\+\+ b\//m.test(text);
  if (!isUnified) return { files: [] };
  const files: string[] = [];
  for (const raw of text.split("\n")) {
    const m =
      raw.match(/^diff --git a\/(.+?) b\//) ?? raw.match(/^\+\+\+ b\/(.+)$/);
    if (m && !files.includes(m[1]) && files.length < 8) files.push(m[1]);
  }
  const added = (text.match(/^\+(?!\+\+)/gm) ?? []).length;
  const deleted = (text.match(/^(?!--)-/gm) ?? []).length;
  return {
    files,
    ...(added + deleted > 0 ? { diff: { added, deleted } } : {}),
  };
}

function runText(run: AgentRun, session: Session): string {
  const taskTitle = run.taskId
    ? session.tasks.find((t) => t.id === run.taskId)?.title
    : undefined;
  const actor =
    run.kind === "planning"
      ? "Planificador"
      : run.kind === "review"
        ? "Revisor"
        : "Constructor";
  const label = runLabels[run.status] ?? run.status;
  if (run.kind === "task") {
    const what = taskTitle ? `«${firstLine(taskTitle, 80)}»` : `tarea ${run.id.slice(0, 8)}`;
    return `${actor} · ${run.status === "completed" ? "completó" : run.status === "running" ? "ejecuta" : run.status === "queued" ? "en cola:" : run.status === "failed" ? "falló en" : run.status === "waiting_permission" ? "espera permiso en" : "en"} ${what} (${label})`;
  }
  if (run.kind === "review")
    return `${actor} · ${label.toLowerCase()} la revisión independiente (${run.id.slice(0, 8)})`;
  return `${actor} · ${label.toLowerCase()} la planificación (${run.id.slice(0, 8)})`;
}

function approvedFor(session: Session, milestone: "approach" | "execution") {
  const v = currentVersion(session);
  return (
    !!v &&
    session.approvals.some(
      (a) =>
        a.milestone === milestone &&
        a.version === v.version &&
        a.digest === v.digest &&
        a.decision === "approved",
    )
  );
}

export function buildActivityLog(state: Workspace, session: Session): ActivityLog {
  const entries: ActivityEntry[] = [];
  const runs = (state.runs ?? []).filter((r) => r.sessionId === session.id);
  const runById = new Map(runs.map((r) => [r.id, r]));

  for (const m of session.messages ?? []) {
    entries.push({
      id: `msg:${m.id}`,
      kind: "message",
      sectionId: "conversation",
      lane: "main",
      actor: m.role === "user" ? "Tú" : (m.model ?? "Daedalus · planificación"),
      markId: m.role === "user" ? "person" : `planner:${session.id}`,
      markLabel: m.role === "user" ? "Tú" : (m.model ?? "Planificador"),
      isPerson: m.role === "user",
      text:
        m.role === "user"
          ? `Pediste: ${firstLine(m.content)}`
          : firstLine(m.content),
      at: validAt(m.createdAt),
      detail: m.content,
    });
  }

  for (const run of runs) {
    const { files, diff } = parseChanges(run.changes);
    const actor =
      run.kind === "planning"
        ? "Planificador"
        : run.kind === "review"
          ? "Revisor"
          : "Constructor";
    const missingConnector = !!orphanedRunReason(state, run);
    entries.push({
      id: `run:${run.id}`,
      kind: "run",
      sectionId: sectionOfRun(run),
      lane: run.kind === "task" ? "task" : "main",
      actor,
      markId: `${run.kind}:${session.id}`,
      markLabel: run.model ?? actor,
      working:
        ACTIVE.has(run.status) &&
        run.status !== "uncertain" &&
        !missingConnector,
      text: runText(run, session),
      at: validAt(run.finishedAt ?? run.startedAt ?? run.createdAt),
      detail: run.output ? firstLine(run.output, 2000) : undefined,
      ...(files.length ? { files } : {}),
      ...(diff ? { diff } : {}),
      status: run.status,
      runId: run.id,
      ...(missingConnector
        ? { needsUser: true, target: "activity" as const }
        : run.status === "waiting_permission"
          ? { needsUser: true, target: "activity" as const }
          : {}),
    });
  }

  for (const p of (state.permissions ?? []).filter((x) => !x.decision)) {
    const run = runById.get(p.runId);
    if (!run) continue;
    entries.push({
      id: `perm:${p.id}`,
      kind: "permission",
      sectionId: sectionOfRun(run),
      lane: run.kind === "task" ? "task" : "main",
      actor: "Permiso en espera",
      markId: `${run.kind}:${session.id}`,
      markLabel: run.kind === "task" ? "Constructor" : run.kind === "review" ? "Revisor" : "Planificador",
      working: true,
      text: `Esperando tu decisión: ${firstLine(p.description || p.method, 120)}${
        p.method && p.method !== p.description ? ` (${p.method})` : ""
      }`,
      at: validAt(p.createdAt),
      status: "waiting_permission",
      runId: p.runId,
      permissionId: p.id,
      target: "activity",
      needsUser: true,
    });
  }

  // Aprobación pendiente visible (fase approach/plan sin aprobación vigente).
  const v = currentVersion(session);
  if (v && session.phase === "approach" && !approvedFor(session, "approach")) {
    entries.push({
      id: `approval:${v.digest}`,
      kind: "approval",
      sectionId: "plan",
      lane: "main",
      actor: "Aprobación en espera",
      markId: `planner:${session.id}`,
      markLabel: "Planificador",
      text: `Aprobación del enfoque pendiente (v${v.version} · ${v.digest.slice(0, 8)})`,
      at: validAt(v.createdAt ?? session.updatedAt ?? session.createdAt),
      target: "proposal",
      needsUser: true,
    });
  } else if (v && session.phase === "plan" && !approvedFor(session, "execution")) {
    entries.push({
      id: `approval:${v.digest}`,
      kind: "approval",
      sectionId: "plan",
      lane: "main",
      actor: "Aprobación en espera",
      markId: `planner:${session.id}`,
      markLabel: "Planificador",
      text: `Aprobación de la ejecución pendiente (v${v.version} · ${v.digest.slice(0, 8)})`,
      at: validAt(v.createdAt ?? session.updatedAt ?? session.createdAt),
      target: "proposal",
      needsUser: true,
    });
  }

  for (const ev of (state.events ?? []).filter((e) => e.sessionId === session.id)) {
    const run = ev.runId ? runById.get(ev.runId) : undefined;
    entries.push({
      id: `event:${ev.id}`,
      kind: "event",
      sectionId: run ? sectionOfRun(run) : "conversation",
      lane: run?.kind === "task" ? "task" : "main",
      actor: "Daedalus",
      markId: run ? `${run.kind}:${session.id}` : `planner:${session.id}`,
      markLabel: "Daedalus",
      text: firstLine(ev.message, 160),
      at: validAt(ev.at),
      ...(run ? { runId: run.id } : {}),
    });
  }

  entries.sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : Number.POSITIVE_INFINITY;
    const tb = b.at ? Date.parse(b.at) : Number.POSITIVE_INFINITY;
    return ta - tb;
  });

  const bySection = new Map<ActivitySectionId, ActivityEntry[]>();
  for (const e of entries) {
    const arr = bySection.get(e.sectionId) ?? [];
    arr.push(e);
    bySection.set(e.sectionId, arr);
  }
  const sections: ActivitySection[] = ORDER.filter((id) => bySection.has(id)).map(
    (id) => ({ id, title: TITLES[id], entries: bySection.get(id)! }),
  );

  return { title: session.title, sessionId: session.id, sections, entries, total: entries.length };
}

export function summarizeRunsBetween(
  runs: AgentRun[],
  fromExclusive?: string | null,
  toInclusive?: string,
): { count: number; failed: boolean; durationSeconds: number | null } {
  const FINISHED = new Set(["completed", "failed", "cancelled"]);
  let toMs: number | undefined;
  if (toInclusive !== undefined) {
    toMs = Date.parse(toInclusive);
    if (Number.isNaN(toMs)) return { count: 0, failed: false, durationSeconds: null };
  }
  let fromMs: number | undefined;
  if (fromExclusive != null) {
    const parsed = Date.parse(fromExclusive);
    if (!Number.isNaN(parsed)) fromMs = parsed;
  }
  let count = 0;
  let failed = false;
  let durationSumMs = 0;
  let durationCount = 0;
  for (const run of runs) {
    if (!FINISHED.has(run.status)) continue;
    const runAtRaw = run.finishedAt ?? run.startedAt ?? run.createdAt;
    const runAt = Date.parse(runAtRaw);
    if (Number.isNaN(runAt)) continue;
    if (fromMs !== undefined && !(runAt > fromMs)) continue;
    if (toMs !== undefined && !(runAt <= toMs)) continue;
    count += 1;
    if (run.status === "failed" || run.status === "cancelled") failed = true;
    const startRaw = run.startedAt ?? run.createdAt;
    const finishedMs = run.finishedAt != null ? Date.parse(run.finishedAt) : NaN;
    const startMs = Date.parse(startRaw);
    if (!Number.isNaN(finishedMs) && !Number.isNaN(startMs)) {
      const diff = finishedMs - startMs;
      if (diff >= 0) {
        durationSumMs += diff;
        durationCount += 1;
      }
    }
  }
  return {
    count,
    failed,
    durationSeconds: durationCount ? Math.round(durationSumMs / 1000) : null,
  };
}
