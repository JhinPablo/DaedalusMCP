import { describe, expect, it } from "vitest";
import { emptyWorkspace, type Workspace } from "../src/shared/model";
import { Service } from "../src/server/service";
import type { Principal } from "../src/shared/model";

const owner: Principal = { role: "owner", id: "owner" };
const mcp: Principal = { role: "mcp", id: "agent" };
const maintenance: Principal = { role: "maintenance", id: "maintenance" };
const at = "2026-06-01T10:00:00.000Z";

function seeded(): Workspace {
  const state = emptyWorkspace();
  state.projects.push({
    id: "p1",
    name: "Proyecto",
    rootLabel: "project",
    connectorId: "device",
    createdAt: at,
  });
  state.connectors.push({
    id: "device",
    name: "Equipo",
    lastSeen: at,
    codex: true,
    opencode: true,
  });
  state.credentials.push({
    id: "cred",
    label: "Credencial",
    role: "connector",
    hash: "a".repeat(64),
    createdAt: at,
  });
  state.engines = { opencode: { model: "modelo", updatedAt: at } };
  state.sessions.push({
    id: "s1",
    projectId: "p1",
    title: "Chat 1",
    phase: "completed",
    nodes: [],
    messages: [
      { id: "m1", role: "user", content: "Hola", createdAt: at },
    ],
    versions: [],
    approvals: [],
    tasks: [],
    createdAt: at,
    updatedAt: at,
    archivedAt: null,
    deletedAt: null,
  });
  state.runs.push({
    id: "r1",
    sessionId: "s1",
    projectId: "p1",
    kind: "planning",
    status: "completed",
    prompt: "p",
    skills: [],
    output: "",
    createdAt: at,
    finishedAt: at,
  });
  state.permissions.push({
    id: "perm1",
    runId: "r1",
    method: "m",
    description: "d",
    details: {},
    createdAt: at,
  });
  state.visuals.push({
    id: "v1",
    sessionId: "s1",
    kind: "mind_map",
    title: "Mapa",
    version: 1,
    revision: 1,
    digest: "d",
    nodes: [{ id: "n1", label: "N" }],
    edges: [],
    source: "mcp",
    createdBy: "agent",
    createdAt: at,
    updatedAt: at,
  });
  state.artifacts.push({
    id: "a1",
    runId: "r1",
    name: "r.md",
    key: "artifacts/r1/result.md",
    mediaType: "text/markdown",
    size: 1,
    createdAt: at,
  });
  state.events.push(
    { id: "e-global", at, type: "credential.created", message: "global" },
    { id: "e-session", at, type: "run.completed", message: "sesión", sessionId: "s1", runId: "r1" },
  );
  state.releases.push(
    {
      id: "rel-agent",
      sessionId: "s1",
      repository: "JhinPablo/DaedalusMCP",
      branch: "daedalus/x",
      commit: "a".repeat(40),
      baseCommit: "b".repeat(40),
      tree: "c".repeat(40),
      checks: "passed",
      status: "published",
      createdAt: at,
      updatedAt: at,
    },
    {
      id: "rel-repo",
      kind: "repository",
      sessionId: "repository",
      repository: "JhinPablo/DaedalusMCP",
      branch: "staging",
      commit: "d".repeat(40),
      baseCommit: "e".repeat(40),
      tree: "f".repeat(40),
      checks: "passed",
      status: "published",
      createdAt: at,
      updatedAt: at,
    },
    {
      id: "rel-boot",
      kind: "bootstrap",
      sessionId: "bootstrap",
      repository: "JhinPablo/DaedalusMCP",
      branch: "main",
      commit: "1".repeat(40),
      baseCommit: "1".repeat(40),
      tree: "2".repeat(40),
      checks: "passed",
      status: "published",
      createdAt: at,
      updatedAt: at,
    },
  );
  return state;
}

function harness() {
  let state = seeded();
  const service = new Service(
    { read: () => state, write: (next) => { state = next; } },
    { put: async () => {}, get: async () => null },
  );
  const call = (path: string, p: Principal, body?: unknown) =>
    service.handle(
      new Request("http://localhost" + path, {
        method: body === undefined ? "GET" : "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
      p,
    );
  return { service, get state() { return state; }, call };
}

describe("purga de todos los chats (mantenimiento)", () => {
  it("solo owner/mantenimiento con confirmación literal; conserva proyectos, conectores, credenciales y ajustes", async () => {
    const h = harness();
    expect(
      (await h.call("/api/workspace/reset-chats", mcp, { confirm: "BORRAR TODOS LOS CHATS" }))
        .status,
    ).toBe(403);
    expect(
      (await h.call("/api/workspace/reset-chats", owner, { confirm: "borrar" })).status,
    ).toBe(400);
    expect(h.state.sessions).toHaveLength(1);

    const res = await h.call("/api/workspace/reset-chats", owner, {
      confirm: "BORRAR TODOS LOS CHATS",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      removed: Record<string, number>;
      kept: Record<string, unknown>;
    };
    expect(body.ok).toBe(true);
    expect(body.removed).toEqual({
      sessions: 1,
      runs: 1,
      permissions: 1,
      visuals: 1,
      artifacts: 1,
      releases: 1,
      events: 1,
    });
    expect(body.kept).toMatchObject({
      projects: 1,
      connectors: 1,
      credentials: 1,
      engines: true,
      globalReleases: 2,
    });

    const s = h.state;
    expect(s.sessions).toEqual([]);
    expect(s.runs).toEqual([]);
    expect(s.permissions).toEqual([]);
    expect(s.visuals).toEqual([]);
    expect(s.artifacts).toEqual([]);
    expect(s.projects).toHaveLength(1);
    expect(s.connectors).toHaveLength(1);
    expect(s.credentials).toHaveLength(1);
    expect(s.engines?.opencode?.model).toBe("modelo");
    expect(s.releases.map((r) => r.id).sort()).toEqual(["rel-boot", "rel-repo"]);
    expect(s.events.map((e) => e.id)).not.toContain("e-session");
    expect(s.events.some((e) => e.id === "e-global")).toBe(true);
    expect(s.events.some((e) => e.type === "workspace.chats_reset")).toBe(true);
    expect(s.revision).toBeGreaterThan(0);
  });

  it("la credencial de mantenimiento solo lee estado y purga chats", async () => {
    const h = harness();
    expect((await h.call("/api/state", maintenance)).status).toBe(200);
    expect(
      (await h.call("/api/chat", maintenance, {
        projectId: "p1",
        message: "hola",
      })).status,
    ).toBe(403);
    expect(
      (await h.call("/api/workspace/reset-chats", maintenance, { confirm: "no" }))
        .status,
    ).toBe(400);
    const res = await h.call("/api/workspace/reset-chats", maintenance, {
      confirm: "BORRAR TODOS LOS CHATS",
    });
    expect(res.status).toBe(200);
    const after = (await (await h.call("/api/state", maintenance)).json()) as Workspace;
    expect(after.sessions).toEqual([]);
    expect(after.runs).toEqual([]);
    expect(after.projects).toHaveLength(1);
    expect(after.connectors).toHaveLength(1);
    expect(after.credentials[0].hash).toBe("");
  });
});
