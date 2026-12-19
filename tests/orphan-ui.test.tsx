import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Composer } from "../src/web/Composer";
import { buildActivityLog } from "../src/web/activityLog";
import {
  emptyWorkspace,
  type Workspace,
} from "../src/shared/model";

const { stateRef } = vi.hoisted(() => ({
  stateRef: { current: null as Workspace | null },
}));
vi.mock("../src/web/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/web/api")>();
  return {
    ...actual,
    useWorkspace: () => ({
      state: stateRef.current,
      error: "",
      refresh: async () => {},
      updateAvailable: false,
      deployedBuildId: undefined,
    }),
  };
});
import { App } from "../src/web/App";

const oldIso = () => new Date(Date.now() - 10 * 60_000).toISOString();

function fixture(
  connectorOld: boolean,
  runStatus: "queued" | "uncertain" | "running",
): Workspace {
  const state = emptyWorkspace();
  state.projects.push({
    id: "p1",
    name: "Proyecto",
    rootLabel: "project",
    connectorId: "device",
    createdAt: oldIso(),
  });
  state.connectors.push({
    id: "device",
    name: "Equipo",
    lastSeen: connectorOld ? oldIso() : new Date().toISOString(),
    codex: true,
    opencode: true,
    planning: true,
  });
  state.sessions.push({
    id: "s-old",
    projectId: "p1",
    title: "Chat viejo",
    phase: "planning",
    nodes: [],
    messages: [
      { id: "m1", role: "user", content: "Idea", createdAt: oldIso() },
      {
        id: "m2",
        role: "user",
        content: "Sube los cambios a main",
        createdAt: oldIso(),
        queued: true,
      },
    ],
    versions: [],
    approvals: [],
    tasks: [],
    createdAt: oldIso(),
    updatedAt: oldIso(),
    archivedAt: null,
    deletedAt: null,
  });
  state.runs.push({
    id: "run-old",
    sessionId: "s-old",
    projectId: "p1",
    kind: "planning",
    status: runStatus,
    connectorId: runStatus === "queued" ? undefined : "device",
    startedAt: runStatus === "queued" ? undefined : oldIso(),
    prompt: "p",
    skills: [],
    output: "",
    createdAt: oldIso(),
  });
  return state;
}

describe("UI honesta para runs huérfanos", () => {
  it("el chat viejo con conector muerto muestra estado honesto y acciones, no 'Planeando · Ns'", () => {
    vi.stubGlobal("location", { hash: "#chat/s-old", origin: "https://test", host: "test" });
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      for (const status of ["running", "uncertain", "queued"] as const) {
        stateRef.current = fixture(true, status);
        const html = renderToStaticMarkup(<App />);
        expect(html).toContain("Sin conexión con tu equipo · ejecución huérfana");
        expect(html).toContain("Cancelar y continuar");
        expect(html).toContain("Revisar");
        expect(html).not.toContain("Planeando ·");
        expect(html).not.toContain("Hay trabajo en curso en este chat");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("con conector vivo el banner de cola se mantiene y añade 'Abrir chat nuevo'", () => {
    vi.stubGlobal("location", { hash: "#chat/s-old", origin: "https://test", host: "test" });
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      stateRef.current = fixture(false, "running");
      const fresh = stateRef.current;
      fresh.runs[0].startedAt = new Date().toISOString();
      fresh.runs[0].createdAt = new Date().toISOString();
      const html = renderToStaticMarkup(<App />);
      expect(html).toContain("Hay trabajo en curso en este chat");
      expect(html).toContain("Abrir chat nuevo");
      expect(html).toContain("Planeando");
      expect(html).not.toContain("ejecución huérfana");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Composer muestra el aviso de huérfano con Revisar y Abrir chat nuevo", () => {
    const props = {
      message: "",
      onChange: () => {},
      onSubmit: () => {},
      busy: false,
      canSubmitProject: true,
      inputRef: { current: null },
      projects: [{ id: "p1", name: "Proyecto" }],
      targetProject: "p1",
      onSelectProject: () => {},
      showTray: false,
      onOpenConnections: () => {},
      act: async () => ({}),
      onNewChat: () => {},
      onGoWaiting: () => {},
      onOpenVisual: () => {},
    };
    const orphan = renderToStaticMarkup(
      <Composer
        {...props}
        hasActive={false}
        orphanReason="Conector desconectado"
        onReviewActive={() => {}}
      />,
    );
    expect(orphan).toContain("Sin conexión con tu equipo · ejecución huérfana");
    expect(orphan).toContain("Revisar");
    expect(orphan).toContain("Abrir chat nuevo");
    expect(orphan).not.toContain("Hay trabajo en curso en este chat");

    const active = renderToStaticMarkup(<Composer {...props} hasActive />);
    expect(active).toContain("Hay trabajo en curso en este chat");
    expect(active).toContain("Abrir chat nuevo");
  });

  it("Activity no pinta como 'working' un run huérfano", () => {
    const state = fixture(true, "running");
    const session = state.sessions[0];
    const log = buildActivityLog(state, session);
    const entry = log.entries.find((x) => x.id === "run:" + state.runs[0].id)!;
    expect(entry.working).toBe(false);
    expect(entry.needsUser).toBe(true);
    expect(entry.target).toBe("activity");
  });
});
