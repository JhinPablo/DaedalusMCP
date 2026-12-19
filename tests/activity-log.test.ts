import { describe, expect, it } from "vitest";
import { buildActivityLog, parseChanges } from "../src/web/activityLog";
import { buildAgentSwarm } from "../src/web/agentSwarm";
import { buildAgentGraph } from "../src/web/agentGraph";
import {
  emptyWorkspace,
  type AgentRun,
  type Session,
  type Workspace,
} from "../src/shared/model";

const session: Session = {
  id: "s1",
  projectId: "p1",
  title: "Mi tarea",
  phase: "executing",
  nodes: [],
  messages: [
    { id: "m1", role: "user", content: "Haz X", createdAt: "2026-01-01T10:00:00.000Z" },
    { id: "m2", role: "assistant", content: "Claro", createdAt: "2026-01-01T10:01:00.000Z" },
    { id: "m3", role: "user", content: "sin hora válida", createdAt: "nope" },
  ],
  versions: [
    {
      version: 2,
      digest: "abcdef0123456789",
      proposal: undefined as never,
      createdAt: "2026-01-01T10:02:00.000Z",
    },
  ],
  approvals: [],
  tasks: [
    { id: "t1", title: "Implementar X", prompt: "p", acceptance: ["ok"], skills: [], areas: [], dependsOn: [], status: "running" },
  ],
  createdAt: "2026-01-01T09:00:00.000Z",
};

function run(partial: Partial<AgentRun>): AgentRun {
  return {
    id: "r1",
    sessionId: "s1",
    projectId: "p1",
    kind: "planning",
    status: "completed",
    prompt: "p",
    skills: [],
    output: "",
    createdAt: "2026-01-01T10:03:00.000Z",
    ...partial,
  };
}

function state(runs: AgentRun[]): Workspace {
  return {
    ...emptyWorkspace(),
    sessions: [session],
    runs,
    permissions: [
      {
        id: "perm1",
        runId: "r-task",
        method: "item/permissions/requestApproval",
        description: "bash fuera del proyecto",
        details: {},
        createdAt: "2026-01-01T10:05:00.000Z",
      },
    ],
    events: [
      { id: "e1", at: "2026-01-01T10:06:00.000Z", sessionId: "s1", type: "note", message: "Evento real" },
    ],
  };
}

describe("buildActivityLog", () => {
  it("ordena, agrupa Plan/Build/Review, marca carriles task y permiso pendiente", () => {
    const log = buildActivityLog(
      state([
        run({ id: "r-plan", kind: "planning", output: "plan ok" }),
        run({ id: "r-task", kind: "task", taskId: "t1", status: "waiting_permission", changes: "src/a.ts | 2 +-" }),
        run({ id: "r-review", kind: "review", createdAt: "2026-01-01T10:20:00.000Z", output: "pass" }),
      ]),
      session,
    );
    expect(log.total).toBe(log.entries.length);
    expect(log.sections.map((s) => s.id)).toEqual(expect.arrayContaining(["plan", "build", "review", "conversation"]));
    const task = log.entries.find((e) => e.id === "run:r-task")!;
    expect(task.lane).toBe("task");
    expect(task.sectionId).toBe("build");
    // changes en formato --stat (no diff unificado): sin chips inventados
    expect(task.files).toBeUndefined();
    expect(task.diff).toBeUndefined();
    const perm = log.entries.find((e) => e.kind === "permission")!;
    expect(perm.needsUser).toBe(true);
    expect(perm.target).toBe("activity");
    expect(perm.at).toBe("2026-01-01T10:05:00.000Z");
    // orden cronológico entre las que tienen hora
    const timed = log.entries.filter((e) => e.at);
    const times = timed.map((e) => Date.parse(e.at!));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // sin horas inventadas
    const noTime = log.entries.find((e) => e.id === "msg:m3");
    expect(noTime?.at).toBeUndefined();
  });

  it("parseChanges solo cuenta diff unificado inequívoco", () => {
    const unified = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,3 @@",
      "+nueva",
      "-vieja",
    ].join("\n");
    expect(parseChanges(unified)).toEqual({ files: ["src/a.ts"], diff: { added: 1, deleted: 1 } });
    expect(parseChanges("src/a.ts | 3 ++-\n 1 file changed")).toEqual({ files: [] });
    expect(parseChanges("")).toEqual({ files: [] });
  });
});

describe("buildAgentSwarm", () => {
  it("agrupa por sesión con precedencias y conteos reales, sin costes", () => {
    const ws = state([
      run({ id: "r-plan", kind: "planning", status: "completed", model: "deepseek" }),
      run({
        id: "r-task",
        kind: "task",
        taskId: "t1",
        status: "waiting_permission",
        model: "opencode-go/x",
        branch: "daedalus/r-task",
        createdAt: "2026-01-01T10:10:00.000Z",
        finishedAt: "2026-01-01T10:12:00.000Z",
      }),
    ]);
    const swarm = buildAgentSwarm(ws);
    expect(swarm.totalAgents).toBe(2);
    expect(swarm.totalSubAgents).toBe(1);
    expect(swarm.running).toBe(1);
    expect(swarm.needsYou).toBeGreaterThan(0);
    const lead = swarm.leads[0];
    expect(lead.sessionId).toBe("s1");
    expect(lead.needsYou).toBeGreaterThan(0);
    expect(lead.subTotal).toBe(1);
    expect(lead.durationLabel).toBe("2 min");
    expect(JSON.stringify(swarm)).not.toMatch(/\$\d|\bcost\b|\bprecio\b/i);
  });

  it("sin finishedAt no inventa duración; failed precede a running", () => {
    const ws = state([
      run({ id: "a", kind: "task", taskId: "t1", status: "running" }),
      run({ id: "b", kind: "task", taskId: "t1", status: "failed", createdAt: "2026-01-01T11:00:00.000Z" }),
    ]);
    ws.permissions = [];
    const swarm = buildAgentSwarm(ws);
    expect(swarm.leads[0].status).toBe("failed");
    expect(swarm.leads[0].durationLabel).toBeUndefined();
  });

  it("grafo: handoffs sin pérdidas inventadas cuando no consta nada", () => {
    const ws = state([run({ id: "r-plan", kind: "planning", status: "completed", output: "plan" })]);
    ws.permissions = [];
    const graph = buildAgentGraph(ws, session);
    expect(graph.nodes.map((n) => n.id)).toEqual(["planner", "builder", "reviewer"]);
    expect(graph.handoffs[0].passed.join(" ")).toContain("digest abcdef01");
    expect(graph.handoffs[0].warnings).toContain("Sin pérdidas registradas.");
    expect(graph.handoffs[1].warnings).toContain("Sin paquete registrado todavía.");
  });
});
