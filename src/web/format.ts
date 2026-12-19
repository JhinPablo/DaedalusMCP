export const phaseLabels: Record<string, string> = {
  idea: "Idea inicial",
  planning: "Explorando",
  approach: "Enfoque por aprobar",
  plan: "Prompt por aprobar",
  executing: "En ejecución",
  review: "Revisión final",
  completed: "Revisado",
  paused: "Necesita atención",
  cancelled: "Cancelado",
};

export const runLabels: Record<string, string> = {
  queued: "En cola",
  running: "En curso",
  waiting_permission: "Espera tu permiso",
  completed: "Completada",
  failed: "Fallida",
  cancelled: "Cancelada",
  uncertain: "Resultado por reconciliar",
};

export const stamp = (date: string) =>
  new Date(date).toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export const stampDate = (date: string) =>
  new Date(date).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export function relativeTime(iso: string, nowMs = Date.now()): string {
  const diff = Math.max(0, nowMs - Date.parse(iso));
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  return new Date(iso).toLocaleDateString("es-CO", {
    day: "2-digit",
    month: "short",
  });
}
