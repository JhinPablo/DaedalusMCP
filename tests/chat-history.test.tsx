import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Engine } from "../src/shared/engine";
import {
  emptyWorkspace,
  normalizeSession,
  normalizeWorkspace,
  type Principal,
  type Proposal,
  type Session,
  type Workspace,
} from "../src/shared/model";
import {
  ChatHistory,
  filterSessions,
  groupSessionsByProject,
  pinnedSessions,
} from "../src/web/ChatHistory";
import {
  App,
  deriveCurrentSession,
  sessionsForProject,
} from "../src/web/App";
import { vi } from "vitest";

const owner: Principal = { role: "owner", id: "owner" },
  connector: Principal = { role: "connector", id: "device" };

const proposal = (objective: string): Proposal => ({
  objective,
  scope: "Alcance acotado con pruebas.",
  alternatives: [
    { title: "A", explanation: "Opción A.", tradeoffs: "Coste A." },
    { title: "B", explanation: "Opción B.", tradeoffs: "Coste B." },
  ],
  recommendation: "A por simplicidad.",
  critique: "Validar con pruebas.",
  prompt: "Implementa: " + objective,
  tasks: [
    {
      id: "task",
      title: "Tarea",
      prompt: "Implementa la tarea.",
      acceptance: ["Funciona."],
      dependsOn: [],
      skills: [],
      areas: ["src"],
    },
  ],
});

function setup() {
  const state: Workspace = emptyWorkspace();
  state.projects.push({
    id: "project",
    name: "Proyecto",
    rootLabel: "project",
    connectorId: "device",
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  state.connectors.push({
    id: "device",
    name: "Equipo",
    lastSeen: new Date().toISOString(),
    codex: true,
    opencode: true,
    planning: true,
  });
  return { state, e: new Engine(state) };
}

describe("un solo chat por defecto", () => {
  it("reutiliza una sesión completada: conserva versiones/aprobaciones viejas y la siguiente propuesta es una versión nueva", () => {
    const { state, e } = setup();
    const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
    const v1 = e.propose(owner, s.id, proposal("Crear un contador"));
    e.decide(owner, s.id, "approach", v1.version, v1.digest, "approved", "ok");
    const oldApprovals = structuredClone(s.approvals);
    const oldDigest = v1.digest;
    s.phase = "completed";

    const sent = e.sendChat(owner, {
      sessionId: s.id,
      projectId: "project",
      message: "Ahora añade un botón de reinicio.",
    });
    expect(sent.created).toBe(false);
    expect(sent.queued).toBe(false);
    expect(state.sessions).toHaveLength(1);
    expect(s.phase).toBe("planning");
    expect(s.versions).toHaveLength(1);
    expect(s.approvals).toEqual(oldApprovals);
    expect(s.messages.at(-1)?.content).toContain("botón de reinicio");

    const run = e.claim(connector)!;
    e.finish(connector, run.id, {
      status: "completed",
      proposal: proposal("Contador con reinicio"),
    });
    expect(state.sessions).toHaveLength(1);
    expect(s.versions).toHaveLength(2);
    expect(s.versions[0].digest).toBe(oldDigest);
    expect(s.versions[0].proposal.objective).toBe("Crear un contador");
    expect(s.versions[1].proposal.objective).toBe("Contador con reinicio");
    expect(s.approvals).toEqual(oldApprovals);
    expect(s.phase).toBe("approach");
  });

  it("sin sessionId reutiliza la sesión reutilizable más reciente del proyecto; newSession sí crea una nueva", () => {
    const { state, e } = setup();
    const older = e.createSession(owner, "project", "Vieja", "Idea vieja");
    const newer = e.createSession(owner, "project", "Reciente", "Idea reciente");
    older.updatedAt = "2026-01-01T00:00:00.000Z";
    newer.updatedAt = "2026-06-01T00:00:00.000Z";

    const sent = e.sendChat(owner, {
      projectId: "project",
      message: "Continúa esto",
    });
    expect(sent.session.id).toBe(newer.id);
    expect(sent.created).toBe(false);
    expect(state.sessions).toHaveLength(2);

    const fresh = e.sendChat(owner, {
      projectId: "project",
      message: "Tema totalmente nuevo",
      newSession: true,
    });
    expect(fresh.created).toBe(true);
    expect(fresh.session.id).not.toBe(newer.id);
    expect(state.sessions).toHaveLength(3);
  });

  it("con una ejecución activa añade el mensaje al mismo chat sin crear sesión ni run nuevos", () => {
    const { state, e } = setup();
    const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
    e.plan(owner, s.id, "Planea el contador");
    const runsBefore = state.runs.length;

    const sent = e.sendChat(owner, {
      sessionId: s.id,
      message: "Y que soporte teclado",
    });
    expect(sent.queued).toBe(true);
    expect(sent.run).toBeNull();
    expect(state.sessions).toHaveLength(1);
    expect(state.runs).toHaveLength(runsBefore);
    expect(s.messages.at(-1)?.content).toBe("Y que soporte teclado");
    expect(s.messages.at(-1)?.queued).toBe(true);
    expect(s.phase).toBe("planning");
  });

  it("al quedar idle en idea, el follow-up en cola se drena una vez a un nuevo ciclo de planeación", () => {
    const { state, e } = setup();
    const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
    e.plan(owner, s.id, "Planea el contador");
    e.sendChat(owner, { sessionId: s.id, message: "Y que soporte teclado" });
    const first = e.claim(connector)!;
    e.finish(connector, first.id, {
      status: "completed",
      reply: "¿De qué tamaño?",
      output: "¿De qué tamaño?",
    });
    expect(s.phase).toBe("planning");
    expect(s.messages.some((m) => m.queued)).toBe(false);
    const planningRuns = state.runs.filter((r) => r.kind === "planning");
    expect(planningRuns).toHaveLength(2);
    expect(planningRuns[1].prompt).toContain("Y que soporte teclado");
    expect(state.sessions).toHaveLength(1);
  });

  it("con propuesta nueva (fase approach) el follow-up NO se drena: queda en cola para revisión manual", () => {
    const { state, e } = setup();
    const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
    e.plan(owner, s.id, "Planea el contador");
    e.sendChat(owner, { sessionId: s.id, message: "Apunte extra" });
    const run = e.claim(connector)!;
    e.finish(connector, run.id, {
      status: "completed",
      proposal: proposal("Crear un contador"),
    });
    expect(s.phase).toBe("approach");
    expect(state.runs.filter((r) => r.kind === "planning")).toHaveLength(1);
    expect(s.messages.find((m) => m.content === "Apunte extra")?.queued).toBe(true);
  });

  it("no reutiliza sesiones archivadas o en papelera al buscar la reutilizable", () => {
    const { state, e } = setup();
    const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
    e.archiveSession(owner, s.id);
    expect(e.reusableSession("project")).toBeUndefined();
    const sent = e.sendChat(owner, {
      projectId: "project",
      message: "Empiezo de nuevo",
    });
    expect(sent.created).toBe(true);
    expect(state.sessions).toHaveLength(2);
  });
});

describe("renombrar, archivar, papelera y restauración", () => {
  it("filtrar del listado activo, restaurar y ordenar por updatedAt", () => {
    const { e } = setup();
    const a = e.createSession(owner, "project", "Alpha", "Primero");
    const b = e.createSession(owner, "project", "Beta", "Segundo");
    a.updatedAt = "2026-01-01T00:00:00.000Z";
    b.updatedAt = "2026-02-01T00:00:00.000Z";
    expect(filterSessions([a, b], "active", "").map((s) => s.id)).toEqual([
      b.id,
      a.id,
    ]);

    e.renameSession(owner, a.id, "Alpha renombrado");
    expect(a.title).toBe("Alpha renombrado");
    expect(Date.parse(a.updatedAt)).toBeGreaterThan(Date.parse(b.updatedAt));
    expect(filterSessions([a, b], "active", "").at(0)?.id).toBe(a.id);

    e.archiveSession(owner, a.id);
    expect(filterSessions([a, b], "active", "")).toEqual([b]);
    expect(filterSessions([a, b], "archived", "")).toEqual([a]);

    e.trashSession(owner, a.id);
    expect(filterSessions([a, b], "archived", "")).toEqual([]);
    expect(filterSessions([a, b], "trash", "")).toEqual([a]);

    e.restoreSession(owner, a.id);
    expect(a.archivedAt).toBeNull();
    expect(a.deletedAt).toBeNull();
    expect(filterSessions([a, b], "active", "")).toHaveLength(2);
  });

  it("la búsqueda filtra por título y por mensajes", () => {
    const { e } = setup();
    const a = e.createSession(owner, "project", "Contador", "Necesito un contador verde");
    const b = e.createSession(owner, "project", "Calendario", "Quiero un calendario");
    expect(filterSessions([a, b], "active", "verde")).toEqual([a]);
    expect(filterSessions([a, b], "active", "calendario")).toEqual([b]);
  });

  it("normalizeWorkspace rellena los campos nuevos en sesiones antiguas", () => {
    const legacy = {
      id: "legacy",
      projectId: "project",
      title: "Antigua",
      phase: "idea",
      nodes: [],
      messages: [
        { id: "m1", role: "user", content: "Hola", createdAt: "2026-03-01T00:00:00.000Z" },
      ],
      versions: [],
      approvals: [],
      tasks: [],
      createdAt: "2026-02-01T00:00:00.000Z",
    } as unknown as Session;
    const state = { ...emptyWorkspace(), sessions: [legacy] };
    expect(normalizeSession(legacy).updatedAt).toBe("2026-03-01T00:00:00.000Z");
    const normalized = normalizeWorkspace(state);
    expect(normalized.sessions[0].archivedAt).toBeNull();
    expect(normalized.sessions[0].deletedAt).toBeNull();
    expect(normalized.sessions[0].updatedAt).toBe("2026-03-01T00:00:00.000Z");
  });
});

describe("visibilidad del historial: filtro por defecto, legacy y archivada", () => {
  const makeSession = (
    id: string,
    projectId: string,
    title: string,
    extra: Partial<Session> = {},
  ): Session => ({
    id,
    projectId,
    title,
    phase: "idea",
    nodes: [],
    messages: [
      {
        id: "m-" + id,
        role: "user",
        content: "Hola desde " + title,
        createdAt: "2026-03-01T00:00:00.000Z",
      },
    ],
    versions: [],
    approvals: [],
    tasks: [],
    createdAt: "2026-02-01T00:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    ...extra,
  });

  it("sesión legacy sin updatedAt (backfill derivado) sigue visible en Activos", () => {
    const legacy = makeSession("legacy-vis", "p1", "Legado visible") as Session;
    delete (legacy as { updatedAt?: string }).updatedAt;
    const normalized = normalizeSession(legacy);
    expect(normalized.updatedAt).toBe("2026-03-01T00:00:00.000Z");
    expect(filterSessions([normalized], "active", "")).toEqual([normalized]);
    const html = renderToStaticMarkup(
      <ChatHistory
        sessions={[normalized]}
        onOpen={() => {}}
        onNewChat={() => {}}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Legado visible");
  });

  it('con projectFilter="" (default) el historial muestra sesiones de varios proyectos', () => {
    // Lógica pura equivalente a App: abrir/enviar/crear ya no mutan
    // projectFilter, así que permanece "" salvo cambio explícito en su selector.
    const a = makeSession("s-a", "p1", "De P1", {
      updatedAt: "2026-03-02T00:00:00.000Z",
    });
    const b = makeSession("s-b", "p2", "De P2", {
      updatedAt: "2026-03-03T00:00:00.000Z",
    });
    expect(sessionsForProject([a, b], "").map((s) => s.id)).toEqual(["s-a", "s-b"]);
    expect(
      filterSessions(sessionsForProject([a, b], ""), "active", "").map((s) => s.id),
    ).toEqual(["s-b", "s-a"]);
    expect(sessionsForProject([a, b], "p1")).toEqual([a]);
  });

  it("una sesión archivada persistida no se deriva como actual por defecto", () => {
    const archived = makeSession("s-arch", "p1", "Archivada reciente", {
      updatedAt: "2026-04-01T00:00:00.000Z",
      archivedAt: "2026-04-02T00:00:00.000Z",
    });
    const active = makeSession("s-act", "p1", "Activa antigua", {
      updatedAt: "2026-03-01T00:00:00.000Z",
    });
    expect(deriveCurrentSession([archived, active], archived.id)?.id).toBe("s-act");
    expect(deriveCurrentSession([archived], archived.id)).toBeUndefined();
    expect(deriveCurrentSession([archived, active], active.id)?.id).toBe("s-act");
  });

  it("el estado vacío con filtro de proyecto ofrece «Ver todos los proyectos»", () => {
    const html = renderToStaticMarkup(
      <ChatHistory
        sessions={[]}
        onOpen={() => {}}
        onNewChat={() => {}}
        onAction={() => {}}
        onShowAllProjects={() => {}}
      />,
    );
    expect(html).toContain("Sin chats en este proyecto");
    expect(html).toContain("Ver todos los proyectos");
  });
});

describe("panel de historial (render)", () => {
  it("muestra título, fase, preview, tiempo relativo y filtros", () => {
    const now = Date.parse("2026-06-01T12:00:00.000Z");
    const session: Session = {
      id: "s1",
      projectId: "project",
      title: "Contador accesible",
      phase: "completed",
      nodes: [],
      messages: [
        {
          id: "m1",
          role: "user",
          content: "Necesito un contador con teclado",
          createdAt: "2026-06-01T10:00:00.000Z",
        },
      ],
      versions: [],
      approvals: [],
      tasks: [],
      createdAt: "2026-06-01T09:00:00.000Z",
      updatedAt: "2026-06-01T11:00:00.000Z",
      archivedAt: null,
      deletedAt: null,
    };
    const html = renderToStaticMarkup(
      <ChatHistory
        sessions={[session]}
        currentId="s1"
        now={now}
        onOpen={() => {}}
        onNewChat={() => {}}
        onAction={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain("Historial de chats");
    expect(html).toContain("Contador accesible");
    expect(html).toContain("Necesito un contador con teclado");
    expect(html).toContain("Revisado");
    expect(html).toContain("hace 1 h");
    expect(html).toContain("Activos");
    expect(html).toContain("Archivados");
    expect(html).toContain("Papelera");
    expect(html).toContain("Nuevo chat");
    expect(html).toContain("Renombrar");
    expect(html).toContain("Archivar");
    expect(html).toContain("Eliminar");
  });
});

describe("Fase 2: columna agrupada, fijados y rail", () => {
  const mk = (
    id: string,
    projectId: string,
    title: string,
    extra: Partial<Session> = {},
  ): Session => ({
    id,
    projectId,
    title,
    phase: "idea",
    nodes: [],
    messages: [
      {
        id: "m-" + id,
        role: "user",
        content: "Hola desde " + title,
        createdAt: "2026-06-01T10:00:00.000Z",
      },
    ],
    versions: [],
    approvals: [],
    tasks: [],
    createdAt: "2026-06-01T09:00:00.000Z",
    updatedAt: "2026-06-01T10:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    pinnedAt: null,
    ...extra,
  });
  const names = { p1: "Proyecto Uno", p2: "Proyecto Dos" };

  it("con filtro Todos agrupa por proyecto con cabeceras y anida los chats", () => {
    const a = mk("a", "p1", "Chat de Uno");
    const b = mk("b", "p2", "Chat de Dos");
    const lone = mk("c", "desconocido", "Chat legado");
    const groups = groupSessionsByProject([a, b, lone], names);
    expect(groups.map((g) => g.label)).toEqual([
      "Proyecto Uno",
      "Proyecto Dos",
      "Chats",
    ]);
    const html = renderToStaticMarkup(
      <ChatHistory
        sessions={[a, b, lone]}
        grouped
        projectFilter=""
        projectNames={names}
        onOpen={() => {}}
        onNewChat={() => {}}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Proyecto Uno");
    expect(html).toContain("Proyecto Dos");
    expect(html).toContain("Chat de Uno");
    expect(html).toContain("Chat legado");
  });

  it("Fijados ordena por pinnedAt desc y no duplica en grupos", () => {
    const old = mk("old", "p1", "Fijado antiguo", {
      pinnedAt: "2026-06-01T08:00:00.000Z",
    });
    const recent = mk("recent", "p2", "Fijado reciente", {
      pinnedAt: "2026-06-03T08:00:00.000Z",
    });
    const plain = mk("plain", "p1", "Sin fijar");
    expect(pinnedSessions([old, plain, recent]).map((s) => s.id)).toEqual([
      "recent",
      "old",
    ]);
    const html = renderToStaticMarkup(
      <ChatHistory
        sessions={[old, recent, plain]}
        grouped
        projectFilter=""
        projectNames={names}
        onOpen={() => {}}
        onNewChat={() => {}}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Fijados");
    expect(html.indexOf("Fijado reciente")).toBeLessThan(
      html.indexOf("Fijado antiguo"),
    );
    // Un solo botón primario «Nuevo chat» como acción principal de la columna.
    expect(html.match(/Nuevo chat/g) ?? []).toHaveLength(1);
  });

  it("normalizeSession rellena pinnedAt en sesiones antiguas", () => {
    const legacy = mk("leg", "p1", "Legado") as Session;
    delete (legacy as { pinnedAt?: string | null }).pinnedAt;
    expect(normalizeSession(legacy).pinnedAt).toBeNull();
  });

  it("la sidenav marca la sección actual con aria-current (SSR mínimo)", () => {
    vi.stubGlobal("location", { hash: "" });
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const html = renderToStaticMarkup(<App />);
      expect(html).toContain('aria-current="page"');
      expect(html).toContain("sidenav sidebar");
      expect(html).toContain('aria-label="Navegación"');
      expect(html).not.toContain("icon-rail");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
