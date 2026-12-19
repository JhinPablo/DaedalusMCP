import { describe, expect, it } from "vitest";
import { workspaceNotices } from "../src/shared/notifications";
import {
  emptyWorkspace,
  type AgentRun,
  type ReleaseCandidate,
  type Session,
  type Workspace,
} from "../src/shared/model";

const at = "2026-01-01T02:00:00Z";
function session(id: string, over: Partial<Session> = {}): Session {
  return {
    id,
    projectId: "p1",
    title: "Chat",
    phase: "approach",
    nodes: [],
    messages: [],
    versions: [],
    approvals: [],
    tasks: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: at,
    archivedAt: null,
    deletedAt: null,
    ...over,
  };
}
function run(over: Partial<AgentRun> = {}): AgentRun {
  return {
    id: "run1",
    sessionId: "s1",
    projectId: "p1",
    kind: "planning",
    status: "completed",
    prompt: "",
    skills: [],
    createdAt: at,
    output: "",
    ...over,
  };
}
function release(sessionId: string, over: Partial<ReleaseCandidate> = {}): ReleaseCandidate {
  return {
    id: "rel1",
    sessionId,
    repository: "r",
    branch: "b",
    commit: "c",
    baseCommit: "b",
    tree: "t",
    checks: "passed",
    status: "ready",
    createdAt: at,
    updatedAt: at,
    ...over,
  };
}
function ws(over: Partial<Workspace> = {}): Workspace {
  return { ...emptyWorkspace(), ...over };
}

describe("workspaceNotices", () => {
  it("planning completed avisa de que el chat está listo", () => {
    const notices = workspaceNotices(
      ws({ sessions: [session("s1")], runs: [run({ id: "plan1" })] }),
    );
    expect(notices).toEqual([
      {
        id: "run:plan1:completed",
        sessionId: "s1",
        title: "El chat está listo",
        body: "Daedalus ha respondido. Abre el chat para continuar.",
      },
    ]);
  });

  it("review completed con cambios solicitados pide revisar el chat", () => {
    const notices = workspaceNotices(
      ws({
        sessions: [session("s1")],
        runs: [
          run({
            id: "rev1",
            kind: "review",
            status: "completed",
            output: "changes_requested: faltan pruebas",
          }),
        ],
      }),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      id: "run:rev1:completed",
      sessionId: "s1",
      title: "Revisión final pide cambios",
      body: "Abre el chat para revisar los cambios solicitados.",
    });
  });

  it("omite avisos de sesiones archivadas o en papelera", () => {
    const state = ws({
      sessions: [
        session("archived", { archivedAt: at }),
        session("trashed", { deletedAt: at }),
      ],
    });
    for (const sessionId of ["archived", "trashed"]) {
      const runId = `run-${sessionId}`;
      state.runs.push(
        run({ id: runId, sessionId }),
        run({ id: `perm-run-${sessionId}`, sessionId, status: "waiting_permission" }),
      );
      state.permissions.push({
        id: `perm-${sessionId}`,
        runId: `perm-run-${sessionId}`,
        method: "command",
        description: "Ejecutar",
        details: {},
        createdAt: at,
      });
      state.releases.push(
        release(sessionId, { id: `rel-${sessionId}` }),
        release(sessionId, { id: `rel-pub-${sessionId}`, status: "published" }),
      );
    }
    expect(workspaceNotices(state)).toEqual([]);
  });

  it("mantiene avisos de sesiones activas y de sesiones inexistentes", () => {
    const state = ws({
      sessions: [
        session("active"),
        session("archived", { archivedAt: at }),
        session("trashed", { deletedAt: at }),
      ],
      runs: [
        run({ id: "active-run", sessionId: "active", kind: "task" }),
        run({ id: "missing-run", sessionId: "missing", kind: "planning" }),
        run({ id: "archived-run", sessionId: "archived" }),
        run({ id: "trashed-run", sessionId: "trashed" }),
      ],
      releases: [
        release("active", { id: "active-release" }),
        release("archived", { id: "archived-release" }),
        release("trashed", { id: "trashed-release" }),
      ],
    });
    expect(workspaceNotices(state).map((n) => n.id)).toEqual([
      "run:active-run:completed",
      "run:missing-run:completed",
      "release:active-release:ready",
    ]);
    expect(workspaceNotices(state).map((n) => n.title)).toEqual([
      "Una tarea ha terminado",
      "El chat está listo",
      "Tu vista previa está lista",
    ]);
  });
});
