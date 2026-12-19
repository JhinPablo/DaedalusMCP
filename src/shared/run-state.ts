import {
  activeStatuses,
  type AgentRun,
  type Workspace,
} from "./model";

export function canRetryPreflight(run: AgentRun) {
  return (
    run.kind === "task" &&
    run.status === "failed" &&
    !run.externalSessionId &&
    !run.worktree &&
    !run.branch &&
    !run.baseCommit &&
    (run.preflightFailure === true ||
      run.error ===
        "Las skills seleccionadas exceden el contexto permitido. Reduce la selección.")
  );
}

/** Un conector sin señales durante este tiempo se considera desconectado. */
export const CONNECTOR_STALE_MS = 90_000;
/** Ventana de gracia antes de declarar huérfano un run sin conector vivo. */
export const ORPHAN_GRACE_MS = 90_000;

export function connectorIsLive(
  state: Pick<Workspace, "connectors">,
  connectorId: string | undefined,
  at = Date.now(),
) {
  if (!connectorId) return false;
  const connector = state.connectors.find((c) => c.id === connectorId);
  if (!connector) return false;
  const seen = Date.parse(connector.lastSeen);
  return Number.isFinite(seen) && at - seen < CONNECTOR_STALE_MS;
}

export function runConnectorId(
  state: Pick<Workspace, "projects">,
  run: AgentRun,
) {
  return (
    run.connectorId ??
    state.projects.find((p) => p.id === run.projectId)?.connectorId
  );
}

/**
 * Motivo legible si un run activo quedó huérfano porque el conector que debía
 * atenderlo ya no está vivo. No muta estado: Engine.recoverStale/sendChat y la
 * UI aplican exactamente la misma regla.
 *
 * - running/waiting_permission con conector registrado pero caducado (>90 s):
 *   huérfano de inmediato (comportamiento histórico de recoverStale).
 * - queued/uncertain, o runs cuyo conector ya no existe: huérfanos tras 90 s
 *   desde startedAt/createdAt (ventana de gracia para reconexiones breves).
 */
export function orphanedRunReason(
  state: Pick<Workspace, "connectors" | "projects">,
  run: AgentRun,
  at = Date.now(),
): string | undefined {
  if (!activeStatuses.includes(run.status)) return undefined;
  const connectorId = runConnectorId(state, run);
  const connector = connectorId
    ? state.connectors.find((c) => c.id === connectorId)
    : undefined;
  if (connectorIsLive(state, connectorId, at)) return undefined;
  if (run.status === "uncertain")
    return "Resultado incierto sin conector conectado; requiere reconciliación.";
  if (
    (run.status === "running" || run.status === "waiting_permission") &&
    connector
  )
    return "Conector desconectado durante la ejecución.";
  const started = Date.parse(run.startedAt ?? run.createdAt);
  const ageMs = Number.isFinite(started) ? at - started : Infinity;
  if (ageMs < ORPHAN_GRACE_MS) return undefined;
  if (run.status === "queued")
    return "El conector no está conectado para reclamar la ejecución.";
  return "Conector desconectado durante la ejecución.";
}
