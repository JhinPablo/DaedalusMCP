import { describe, expect, it } from "vitest";
import { waitingItems } from "../src/shared/notifications";
import { emptyWorkspace, type Session, type Workspace } from "../src/shared/model";

function session(over: Partial<Session> = {}): Session {
  return {
    id: "s1", projectId: "p1", title: "Chat", phase: "approach",
    nodes: [], messages: [], versions: [{ version: 2, digest: "d2", proposal: {} as never, createdAt: "2026-01-01T02:00:00Z" } as never],
    approvals: [], tasks: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T02:00:00Z", archivedAt: null, deletedAt: null,
    ...over,
  };
}
function ws(over: Partial<Workspace> = {}): Workspace { return { ...emptyWorkspace(), projects: [{ id: "p1", name: "P", rootLabel: "p", connectorId: "c1", createdAt: "2026-01-01T00:00:00Z" }], ...over }; }

describe("waitingItems", () => {
  it("sin items cuando no aplica", () => {
    expect(waitingItems(ws({ sessions: [session({ phase: "completed" })] }))).toEqual([]);
  });
  it("permiso pendiente -> workshop/activity", () => {
    const items = waitingItems(ws({
      sessions: [session({ phase: "executing" })],
      runs: [{ id: "r1", sessionId: "s1", projectId: "p1", kind: "task", taskId: "t1", status: "waiting_permission", prompt: "", skills: [], createdAt: "2026-01-01T01:00:00Z", output: "" }],
      permissions: [{ id: "perm1", runId: "r1", method: "m", description: "d", details: {}, createdAt: "2026-01-01T03:00:00Z" }],
    }));
    expect(items[0]).toMatchObject({ kind: "permission", sessionId: "s1", runId: "r1", taskId: "t1" });
    expect(items[0].target).toEqual({ view: "workshop", supportPanel: "activity" });
  });
  it("aprobación approach pendiente; aprobación de versión vieja NO cuenta", () => {
    const old = waitingItems(ws({ sessions: [session({ approvals: [{ id: "a1", milestone: "approach", version: 1, digest: "d1", decision: "approved", explanation: "", createdAt: "2026-01-01T01:00:00Z" }] })] }));
    expect(old.map((i) => i.kind)).toContain("approval");
    expect(old[0].target.supportPanel).toBe("proposal");

    const ok = waitingItems(ws({ sessions: [session({ approvals: [{ id: "a1", milestone: "approach", version: 2, digest: "d2", decision: "approved", explanation: "", createdAt: "2026-01-01T01:00:00Z" }] })] }));
    expect(ok.filter((i) => i.kind === "approval")).toEqual([]);
  });
  it("aprobación execution pendiente en fase plan", () => {
    const items = waitingItems(ws({ sessions: [session({ phase: "plan", approvals: [{ id: "a1", milestone: "approach", version: 2, digest: "d2", decision: "approved", explanation: "", createdAt: "2026-01-01T01:00:00Z" }] })] }));
    expect(items.map((i) => i.kind)).toEqual(["approval"]);
    expect(items[0].title).toContain("ejecución");
  });
  it("uncertain, preflight reintentable y orden más antiguos primero", () => {
    const items = waitingItems(ws({
      sessions: [session({ phase: "paused" })],
      runs: [
        { id: "r2", sessionId: "s1", projectId: "p1", kind: "task", taskId: "t2", status: "failed", prompt: "", skills: [], createdAt: "2026-01-01T01:00:00Z", finishedAt: "2026-01-01T01:30:00Z", output: "", preflightFailure: true },
        { id: "r1", sessionId: "s1", projectId: "p1", kind: "task", taskId: "t1", status: "uncertain", prompt: "", skills: [], createdAt: "2026-01-01T00:30:00Z", finishedAt: "2026-01-01T01:00:00Z", output: "" },
      ],
    }));
    expect(items.map((i) => i.kind)).toEqual(["uncertain", "preflight"]);
  });
  it("cuota al 100% sugiere opciones sin acción automática y navega a conexiones", () => {
    const items = waitingItems(ws({
      connectors: [{ id: "c1", name: "Eq", lastSeen: "2026-01-01T04:00:00Z", codex: false, opencode: true, usage: { connected: true, updatedAt: "2026-01-01T04:00:00Z", lastAttemptAt: "2026-01-01T04:00:00Z", windows: { rolling: { status: "rate-limited", usedPercent: 100, remainingPercent: 0, resetsAt: "2026-01-01T09:00:00Z" }, weekly: { status: "ok", usedPercent: 10, remainingPercent: 90, resetsAt: "2026-01-08T00:00:00Z" }, monthly: { status: "ok", usedPercent: 10, remainingPercent: 90, resetsAt: "2026-02-01T00:00:00Z" } } } }],
    }));
    const q = items.find((i) => i.kind === "quota")!;
    expect(q.target.view).toBe("connections");
    expect(q.title).toContain("select_engine");
  });
  it("release ready -> releases", () => {
    const items = waitingItems(ws({ releases: [{ id: "rel1", sessionId: "s1", repository: "r", branch: "b", commit: "c", baseCommit: "b", tree: "t", checks: "passed", status: "ready", createdAt: "2026-01-01T01:00:00Z", updatedAt: "2026-01-01T05:00:00Z" }] }));
    expect(items[0]).toMatchObject({ kind: "release", releaseId: "rel1" });
    expect(items[0].target.view).toBe("releases");
  });
});
