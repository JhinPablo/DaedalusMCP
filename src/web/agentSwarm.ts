import {
  sessionLastUserPreview,
  type AgentRun,
  type RunStatus,
  type Session,
  type Workspace,
} from "../shared/model";
import { waitingItems } from "../shared/notifications";

export type SwarmStatus =
  | "failed"
  | "uncertain"
  | "waiting_permission"
  | "running"
  | "queued"
  | "completed";

export interface SwarmSubAgent {
  runId: string;
  title: string;
  status: RunStatus;
  model?: string;
  branch?: string;
  worktreeLabel?: string;
  active: boolean;
}

export interface SwarmLead {
  sessionId: string;
  title: string;
  roleLabel: string;
  model?: string;
  markId: string;
  markLabel: string;
  status: SwarmStatus;
  needsYou: number;
  subAgents: SwarmSubAgent[];
  subTotal: number;
  subRunning: number;
  subDone: number;
  currentTask: string;
  /** Solo si run representativo tiene createdAt y finishedAt válidos. */
  durationLabel?: string;
  branch?: string;
}

export interface AgentSwarm {
  leads: SwarmLead[];
  totalAgents: number;
  totalSubAgents: number;
  running: number;
  needsYou: number;
}

const ACTIVE: RunStatus[] = ["queued", "running", "waiting_permission", "uncertain"];

function aggregate(runs: AgentRun[]): SwarmStatus {
  const has = (s: RunStatus) => runs.some((r) => r.status === s);
  if (has("failed")) return "failed";
  if (has("uncertain")) return "uncertain";
  if (has("waiting_permission")) return "waiting_permission";
  if (has("running")) return "running";
  if (has("queued")) return "queued";
  return "completed";
}

const ROLE: Record<AgentRun["kind"], string> = {
  planning: "Planner",
  task: "Builder",
  review: "Reviewer",
};

function basename(p?: string) {
  return p ? p.split(/[\\/]/).filter(Boolean).at(-1) : undefined;
}

function durationLabel(run?: AgentRun): string | undefined {
  if (!run?.finishedAt) return undefined;
  const start = Date.parse(run.createdAt);
  const end = Date.parse(run.finishedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return undefined;
  const sec = Math.round((end - start) / 1000);
  if (sec < 60) return `${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

const trunc = (s: string, max = 110) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};

export function buildAgentSwarm(state: Workspace): AgentSwarm {
  const waiting = waitingItems(state);
  const sessions = new Map((state.sessions ?? []).map((s) => [s.id, s]));
  const bySession = new Map<string, AgentRun[]>();
  for (const r of state.runs ?? []) {
    const arr = bySession.get(r.sessionId) ?? [];
    arr.push(r);
    bySession.set(r.sessionId, arr);
  }

  const leads: SwarmLead[] = [];
  let totalSubAgents = 0;
  let running = 0;

  for (const [sessionId, runs] of bySession) {
    const session: Session | undefined = sessions.get(sessionId);
    const sorted = [...runs].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const latest = sorted.at(-1);
    const relevant =
      [...sorted].reverse().find((r) => r.model && (r.kind === "planning" || r.kind === "task")) ??
      [...sorted].reverse().find((r) => r.model) ??
      latest;
    // Rol predominante (conteo; desempate por el run más reciente de ese tipo).
    const counts: Record<AgentRun["kind"], number> = { planning: 0, task: 0, review: 0 };
    for (const r of runs) counts[r.kind]++;
    const predominant = (Object.keys(counts) as Array<AgentRun["kind"]>).sort(
      (a, b) => counts[b] - counts[a],
    )[0];
    const taskRuns = runs.filter((r) => r.kind === "task");
    totalSubAgents += taskRuns.length;
    running += runs.filter((r) => ACTIVE.includes(r.status)).length;

    const needsYou = waiting.filter((w) => w.sessionId === sessionId).length;
    const latestTaskRun = [...taskRuns].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )[0];
    const taskTitle = latestTaskRun?.taskId
      ? session?.tasks.find((t) => t.id === latestTaskRun.taskId)?.title
      : undefined;
    const preview = session ? sessionLastUserPreview(session) : "";
    const currentTask = taskTitle
      ? trunc(taskTitle)
      : latest
        ? `${ROLE[latest.kind]} · ${latest.id.slice(0, 8)}`
        : trunc(preview);

    const lead: SwarmLead = {
      sessionId,
      title: session?.title ?? sessionId,
      roleLabel: predominant ? ROLE[predominant] : "Agente",
      model: relevant?.model,
      markId: `${relevant?.model ?? predominant ?? "agent"}:${sessionId}`,
      markLabel: relevant?.model ?? ROLE[predominant ?? "planning"],
      status: aggregate(runs),
      needsYou,
      subAgents: taskRuns.map((r) => ({
        runId: r.id,
        title:
          (r.taskId && session?.tasks.find((t) => t.id === r.taskId)?.title) ??
          `Tarea ${r.id.slice(0, 8)}`,
        status: r.status,
        model: r.model,
        branch: r.branch,
        worktreeLabel: basename(r.worktree),
        active: ACTIVE.includes(r.status),
      })),
      subTotal: taskRuns.length,
      subRunning: taskRuns.filter((r) => ACTIVE.includes(r.status)).length,
      subDone: taskRuns.filter((r) => r.status === "completed").length,
      currentTask,
      durationLabel: durationLabel(latest?.finishedAt ? latest : relevant),
      branch: latestTaskRun?.branch ?? latest?.branch,
    };
    if (latestTaskRun?.worktree) lead.branch = lead.branch ?? basename(latestTaskRun.worktree);
    leads.push(lead);
  }

  leads.sort((a, b) => {
    const rank = (s: SwarmStatus) =>
      s === "failed" || s === "uncertain"
        ? 0
        : s === "waiting_permission"
          ? 1
          : s === "running"
            ? 2
            : s === "queued"
              ? 3
              : 4;
    return rank(a.status) - rank(b.status) || b.needsYou - a.needsYou;
  });

  return {
    leads,
    totalAgents: (state.runs ?? []).length,
    totalSubAgents,
    running,
    needsYou: waiting.length,
  };
}
