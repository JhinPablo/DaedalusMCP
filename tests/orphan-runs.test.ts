import { describe, expect, it } from "vitest";
import { Engine } from "../src/shared/engine";
import {
  emptyWorkspace,
  type Principal,
  type Proposal,
  type Workspace,
} from "../src/shared/model";
import { Service } from "../src/server/service";

const owner: Principal = { role: "owner", id: "owner" };
const connector: Principal = { role: "connector", id: "device" };
const oldIso = (ms = 10 * 60_000) => new Date(Date.now() - ms).toISOString();

const proposal: Proposal = {
  objective: "Publicar cambios",
  scope: "Staging a main",
  alternatives: [
    { title: "A", explanation: "a", tradeoffs: "a" },
    { title: "B", explanation: "b", tradeoffs: "b" },
  ],
  recommendation: "A",
  critique: "Revisar",
  prompt: "Publica",
  tasks: [
    {
      id: "t1",
      title: "Tarea",
      prompt: "Haz",
      acceptance: ["ok"],
      dependsOn: [],
      skills: [],
      areas: ["src"],
    },
  ],
};

function harness(initial = emptyWorkspace()) {
  let state = initial;
  const blobs = new Map<string, string>();
  const service = new Service(
    {
      read: () => state,
      write: (next) => {
        state = next;
      },
    },
    {
      put: async (k, v) => {
        blobs.set(k, v);
      },
      get: async (k) => blobs.get(k) ?? null,
    },
  );
  const call = (path: string, p: Principal, body: unknown = {}) =>
    service.handle(
      new Request("http://localhost" + path, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
      p,
    );
  return { service, get state() { return state; }, set state(next) { state = next; }, call };
}

async function registered() {
  const h = harness();
  expect(
    (
      await h.call("/api/connector/register", connector, {
        name: "Equipo",
        codex: true,
        opencode: true,
        planning: true,
        projects: [{ id: "project", name: "Proyecto", rootLabel: "project" }],
      })
    ).status,
  ).toBe(200);
  const session = (await (
    await h.call("/api/sessions", owner, {
      projectId: "project",
      title: "Chat viejo",
      idea: "Idea inicial",
    })
  ).json()) as { id: string };
  return {
    service: h.service,
    call: h.call,
    get state() {
      return h.state;
    },
    set state(next: Workspace) {
      h.state = next;
    },
    session,
  };
}

describe("chats viejos con runs huérfanos", () => {
  it.each(["running", "waiting_permission"] as const)(
    "conector muerto >umbral + run %s: POST /api/chat planifica el mensaje nuevo y deja el viejo uncertain",
    async (mode) => {
      const h = await registered();
      const sessionId = h.session.id;
      await h.call("/api/sessions/" + sessionId + "/proposal", owner, proposal);
      const v = h.state.sessions[0].versions.at(-1)!;
      await h.call("/api/sessions/" + sessionId + "/decision", owner, {
        milestone: "approach",
        version: v.version,
        digest: v.digest,
        decision: "approved",
        explanation: "ok",
      });
      const versionsBefore = JSON.stringify(h.state.sessions[0].versions);
      const approvalsBefore = JSON.stringify(h.state.sessions[0].approvals);

      // Primer mensaje: queda en planning (queued) y el conector lo reclama.
      const first = await h.call("/api/chat", owner, {
        sessionId,
        message: "Sube los cambios de staging a main",
      });
      expect(first.status).toBe(200);
      expect(((await first.json()) as { queued: boolean }).queued).toBe(false);
      const oldRun = h.state.runs.at(-1)!;
      expect(oldRun.kind).toBe("planning");
      expect(oldRun.status).toBe("queued");
      await h.call("/api/connector/claim", connector);
      expect(h.state.runs.find((r) => r.id === oldRun.id)?.status).toBe("running");
      if (mode === "waiting_permission") {
        expect(
          (
            await h.call("/api/runs/" + oldRun.id + "/permission", connector, {
              id: "perm-old",
              method: "item/fileChange/requestApproval",
              description: "Modificar archivo",
              details: {},
            })
          ).status,
        ).toBe(200);
        expect(h.state.runs.find((r) => r.id === oldRun.id)?.status).toBe(
          "waiting_permission",
        );
      }

      // El conector muere (>90 s sin señales).
      h.state.connectors[0].lastSeen = oldIso(120_000);

      const second = await h.call("/api/chat", owner, {
        sessionId,
        message: "Mensaje nuevo tras conector muerto",
      });
      expect(second.status).toBe(200);
      const reply = (await second.json()) as {
        sessionId: string;
        runId: string | null;
        queued: boolean;
      };
      expect(reply.queued).toBe(false);
      expect(reply.runId).toBeTruthy();
      expect(reply.runId).not.toBe(oldRun.id);

      const old = h.state.runs.find((r) => r.id === oldRun.id)!;
      expect(old.status).toBe("uncertain");
      expect(old.error).toContain("Conector desconectado");
      expect(old.finishedAt).toBeTruthy();
      expect(
        h.state.events.some(
          (e) => e.type === "run.uncertain" && e.runId === old.id,
        ),
      ).toBe(true);
      if (mode === "waiting_permission")
        expect(
          h.state.permissions.find((p) => p.id === "perm-old")?.decision,
        ).toBe("decline");

      const fresh = h.state.runs.find((r) => r.id === reply.runId)!;
      expect(fresh.kind).toBe("planning");
      expect(fresh.status).toBe("queued");
      expect(fresh.prompt).toContain("Mensaje nuevo tras conector muerto");
      expect(h.state.sessions[0].phase).toBe("planning");
      expect(JSON.stringify(h.state.sessions[0].versions)).toBe(versionsBefore);
      expect(JSON.stringify(h.state.sessions[0].approvals)).toBe(approvalsBefore);
      expect(h.state.sessions[0].messages.at(-1)?.queued).toBeUndefined();
    },
  );

  it("run queued sin reclamar de un conector ausente >umbral se cancela y el mensaje nuevo se planifica", async () => {
    const initialState = emptyWorkspace();
    initialState.projects.push({
      id: "project",
      name: "Proyecto",
      rootLabel: "project",
      connectorId: "missing-connector",
      createdAt: oldIso(),
    });
    initialState.engines = {
      opencode: { model: "m", updatedAt: oldIso() },
    };
    const e = new Engine(initialState);
    const s = e.createSession(owner, "project", "Viejo", "Idea");
    e.plan(owner, s.id, "Mensaje atascado");
    const oldRun = initialState.runs[0];
    oldRun.createdAt = oldIso();
    const h = harness(initialState);

    const res = await h.call("/api/chat", owner, {
      sessionId: s.id,
      message: "Nuevo mensaje",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      runId: string | null;
      queued: boolean;
      created: boolean;
    };
    expect(body.queued).toBe(false);
    expect(body.created).toBe(false);
    expect(body.runId).toBeTruthy();
    expect(body.runId).not.toBe(oldRun.id);

    const old = h.state.runs.find((r) => r.id === oldRun.id)!;
    expect(old.status).toBe("cancelled");
    expect(old.error).toContain("no está conectado");
    expect(old.finishedAt).toBeTruthy();
    expect(
      h.state.events.some((ev) => ev.type === "run.orphaned" && ev.runId === old.id),
    ).toBe(true);
    const fresh = h.state.runs.find((r) => r.id === body.runId)!;
    expect(fresh.kind).toBe("planning");
    expect(fresh.status).toBe("queued");
    expect(fresh.prompt).toContain("Nuevo mensaje");
    expect(h.state.sessions[0].phase).toBe("planning");
  });

  it("con conector vivo mantiene la cola del chat (sin crear run nuevo)", async () => {
    const h = await registered();
    const sessionId = h.session.id;
    await h.call("/api/chat", owner, {
      sessionId,
      message: "Primer mensaje",
    });
    expect(h.state.runs).toHaveLength(1);
    const second = await h.call("/api/chat", owner, {
      sessionId,
      message: "Segundo mensaje mientras trabaja",
    });
    expect(second.status).toBe(200);
    const body = (await second.json()) as { queued: boolean; runId: string | null };
    expect(body.queued).toBe(true);
    expect(body.runId).toBeNull();
    expect(h.state.runs).toHaveLength(1);
    const last = h.state.sessions[0].messages.at(-1)!;
    expect(last.queued).toBe(true);
    expect(last.content).toBe("Segundo mensaje mientras trabaja");
    expect(h.state.sessions[0].phase).toBe("planning");
  });

  it("POST /sessions/:id/recover (Cancelar y continuar) cierra el huérfano y drena el mensaje encolado", async () => {
    const initialState = emptyWorkspace();
    initialState.projects.push({
      id: "project",
      name: "Proyecto",
      rootLabel: "project",
      connectorId: "missing-connector",
      createdAt: oldIso(),
    });
    const e = new Engine(initialState);
    const s = e.createSession(owner, "project", "Viejo", "Idea");
    e.plan(owner, s.id, "Primer mensaje");
    // Mensaje encolado con el run aún "en ventana de gracia".
    const queued = e.sendChat(owner, {
      sessionId: s.id,
      message: "Sube los cambios de staging a main",
    });
    expect(queued.queued).toBe(true);
    const oldRun = initialState.runs[0];
    oldRun.createdAt = oldIso();
    const h = harness(initialState);

    const res = await h.call("/api/sessions/" + s.id + "/recover", owner, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resolved: number; runId: string | null };
    expect(body.runId).toBeTruthy();
    const old = h.state.runs.find((r) => r.id === oldRun.id)!;
    expect(old.status).toBe("cancelled");
    expect(
      h.state.sessions[0].messages.find(
        (m) => m.content === "Sube los cambios de staging a main",
      )?.queued,
    ).toBeUndefined();
    const fresh = h.state.runs.find((r) => r.id === body.runId)!;
    expect(fresh.kind).toBe("planning");
    expect(fresh.prompt).toContain("Sube los cambios de staging a main");
  });

  it("recover descarta una planeación uncertain huérfana y deja el chat listo", async () => {
    const h = await registered();
    const sessionId = h.session.id;
    await h.call("/api/chat", owner, { sessionId, message: "Planear" });
    const old = h.state.runs.at(-1)!;
    await h.call("/api/connector/claim", connector);
    expect(h.state.runs.find((r) => r.id === old.id)?.status).toBe("running");
    h.state.connectors[0].lastSeen = oldIso(120_000);

    const res = await h.call("/api/sessions/" + sessionId + "/recover", owner, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resolved: number };
    expect(body.resolved).toBeGreaterThanOrEqual(1);
    const run = h.state.runs.find((r) => r.id === old.id)!;
    expect(run.status).toBe("failed");
    expect(
      h.state.events.some(
        (ev) => ev.type === "run.reconciled" && ev.runId === old.id,
      ),
    ).toBe(true);
    expect(h.state.sessions[0].phase).toBe("paused");
  });
});
