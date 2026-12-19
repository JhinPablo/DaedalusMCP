import {
  currentVersion,
  type Session,
  type Workspace,
} from "./model";
import { canRetryPreflight } from "./run-state";

export interface Notice {
  id: string;
  title: string;
  body: string;
  sessionId?: string;
}
export function workspaceNotices(state: Workspace): Notice[] {
  const sessionById = new Map(state.sessions.map((s) => [s.id, s]));
  const hidden = (sessionId?: string) => {
    if (!sessionId) return false;
    const session = sessionById.get(sessionId);
    return !!session && !!(session.archivedAt || session.deletedAt);
  };
  const notices: Notice[] = state.permissions
    .filter((p) => !p.decision)
    .map((p) => ({
      id: "permission:" + p.id,
      title: "Daedalus necesita tu permiso",
      body: "Abre el chat para revisar la operación y decidir.",
      sessionId: state.runs.find((r) => r.id === p.runId)?.sessionId,
    }))
    .filter((n) => !hidden(n.sessionId));
  for (const run of state.runs) {
    if (!["completed", "failed", "uncertain"].includes(run.status)) continue;
    if (hidden(run.sessionId)) continue;
    const changesRequested =
      run.kind === "review" &&
      /changes_requested|blocked|Cambios solicitados|Bloquead/i.test(
        run.output ?? "",
      );
    notices.push({
      id: `run:${run.id}:${run.status}`,
      sessionId: run.sessionId,
      title:
        run.status === "completed"
          ? run.kind === "planning"
            ? "El chat está listo"
            : run.kind === "review"
              ? changesRequested
                ? "Revisión final pide cambios"
                : "Revisión final terminada"
              : "Una tarea ha terminado"
          : "Una ejecución necesita atención",
      body:
        run.status === "completed"
          ? run.kind === "planning"
            ? "Daedalus ha respondido. Abre el chat para continuar."
            : changesRequested
              ? "Abre el chat para revisar los cambios solicitados."
              : "Consulta el resultado en el chat de Daedalus."
          : "Abre Daedalus para ver el motivo; no se ha reintentado automáticamente.",
    });
  }
  for (const release of state.releases ?? []) {
    if (!["ready", "published", "failed", "superseded"].includes(release.status))
      continue;
    if (hidden(release.sessionId)) continue;
    notices.push({
      id: `release:${release.id}:${release.status}`,
      sessionId: release.sessionId,
      title:
        release.status === "ready"
          ? "Tu vista previa está lista"
          : release.status === "published"
            ? "Cambio publicado"
            : "La vista previa necesita atención",
      body:
        release.status === "ready"
          ? "Abre el chat para probarla y revisar los cambios."
          : "Consulta el estado de la publicación en Daedalus.",
    });
  }
  return notices;
}

export type WaitingKind =
  | "permission"
  | "approval"
  | "uncertain"
  | "preflight"
  | "paused"
  | "review"
  | "release"
  | "quota";

export interface WaitingTarget {
  view: "workshop" | "execution" | "connections" | "releases";
  supportPanel?: "proposal" | "activity" | "flow" | "visual" | null;
}

export interface WaitingItem {
  kind: WaitingKind;
  sessionId?: string;
  runId?: string;
  taskId?: string;
  releaseId?: string;
  title: string;
  at: string;
  target: WaitingTarget;
}

/** Misma regla que Engine.approved: versión+digest vigentes. */
function approved(s: Session, milestone: "approach" | "execution") {
  const v = currentVersion(s);
  return (
    !!v &&
    s.approvals.some(
      (a) =>
        a.milestone === milestone &&
        a.version === v.version &&
        a.digest === v.digest &&
        a.decision === "approved",
    )
  );
}

function sessionPausedResumable(s: Session, state: Workspace) {
  if (s.phase !== "paused" || !approved(s, "execution")) return false;
  const hasActive = state.runs.some(
    (r) =>
      r.sessionId === s.id &&
      ["queued", "running", "waiting_permission", "uncertain"].includes(r.status),
  );
  return !hasActive && !s.tasks.some((t) => t.status === "failed");
}

export function waitingItems(state: Workspace): WaitingItem[] {
  const items: WaitingItem[] = [];
  const runById = new Map(state.runs.map((r) => [r.id, r]));
  const sessionById = new Map(state.sessions.map((s) => [s.id, s]));

  for (const p of state.permissions.filter((x) => !x.decision)) {
    const run = runById.get(p.runId);
    items.push({
      kind: "permission",
      sessionId: run?.sessionId,
      runId: p.runId,
      taskId: run?.taskId,
      title: "Permiso pendiente de decisión",
      at: p.createdAt,
      target: { view: "workshop", supportPanel: "activity" },
    });
  }

  for (const s of state.sessions) {
    if (s.archivedAt || s.deletedAt) continue;
    const v = currentVersion(s);
    if (s.phase === "approach" && !approved(s, "approach")) {
      items.push({
        kind: "approval",
        sessionId: s.id,
        title: `Aprobación del enfoque pendiente (v${v?.version ?? "—"})`,
        at: v?.createdAt ?? s.updatedAt ?? s.createdAt,
        target: { view: "workshop", supportPanel: "proposal" },
      });
    } else if (s.phase === "plan" && !approved(s, "execution")) {
      items.push({
        kind: "approval",
        sessionId: s.id,
        title: `Aprobación de la ejecución pendiente (v${v?.version ?? "—"})`,
        at: v?.createdAt ?? s.updatedAt ?? s.createdAt,
        target: { view: "workshop", supportPanel: "proposal" },
      });
    }
    if (sessionPausedResumable(s, state)) {
      items.push({
        kind: "paused",
        sessionId: s.id,
        title: "Sesión pausada lista para reanudarse",
        at: s.updatedAt ?? s.createdAt,
        target: { view: "workshop", supportPanel: "proposal" },
      });
    }
  }

  for (const run of state.runs) {
    if (run.status === "uncertain") {
      items.push({
        kind: "uncertain",
        sessionId: run.sessionId,
        runId: run.id,
        taskId: run.taskId,
        title: "Resultado por reconciliar",
        at: run.finishedAt ?? run.startedAt ?? run.createdAt,
        target: { view: "workshop", supportPanel: "activity" },
      });
    }
    if (canRetryPreflight(run)) {
      items.push({
        kind: "preflight",
        sessionId: run.sessionId,
        runId: run.id,
        taskId: run.taskId,
        title: "Tarea reintentable tras fallo de preparación",
        at: run.finishedAt ?? run.createdAt,
        target: { view: "workshop", supportPanel: "activity" },
      });
    }
    if (run.kind === "review" && run.status === "completed") {
      const out = run.output ?? "";
      if (/changes_requested|blocked|Cambios solicitados|Bloquead/i.test(out)) {
        items.push({
          kind: "review",
          sessionId: run.sessionId,
          runId: run.id,
          title: "Revisión final pide cambios",
          at: run.finishedAt ?? run.createdAt,
          target: { view: "workshop", supportPanel: "activity" },
        });
      }
    }
  }

  for (const release of state.releases ?? []) {
    if (release.status === "ready" || release.status === "uncertain") {
      items.push({
        kind: "release",
        sessionId: release.sessionId,
        releaseId: release.id,
        title:
          release.status === "ready"
            ? "Vista previa lista para revisar"
            : "Publicación con resultado incierto",
        at: release.updatedAt ?? release.createdAt,
        target: { view: "releases" },
      });
    }
  }

  for (const c of state.connectors ?? []) {
    const windows = c.usage?.windows;
    if (!windows) continue;
    const exhausted = Object.values(windows).filter(
      (w) => w.status === "rate-limited" || w.usedPercent >= 100 || w.remainingPercent <= 0,
    );
    if (exhausted.length) {
      items.push({
        kind: "quota",
        title:
          "Cuota agotada: puedes esperar al reinicio o cambiar modelo/variante manualmente con select_engine",
        at: c.usage?.updatedAt ?? c.lastSeen,
        target: { view: "connections" },
      });
    }
  }

  void sessionById;
  return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
