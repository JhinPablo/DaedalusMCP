import { describe, expect, it } from "vitest";
import { DomainError, Engine } from "../src/shared/engine";
import {
  currentVersion,
  emptyWorkspace,
  visualInput,
  type Principal,
} from "../src/shared/model";
const proposal = {
  objective: "Crear un contador accesible",
  scope: "Una pantalla local con pruebas.",
  alternatives: [
    { title: "React", explanation: "Estado de componente.", tradeoffs: "Dependencia de React." },
    { title: "HTML", explanation: "DOM directo.", tradeoffs: "Más coordinación manual." },
  ],
  recommendation: "React por consistencia con el proyecto.",
  critique: "Validar teclado y límites del contador.",
  prompt: "Implementa un contador accesible con pruebas.",
  tasks: [
    {
      id: "counter",
      title: "Contador",
      prompt: "Implementa el contador.",
      acceptance: ["Se puede operar con teclado."],
      dependsOn: [],
      skills: [],
      areas: ["src"],
    },
  ],
};

const owner: Principal = { role: "owner", id: "owner" },
  mcp: Principal = { role: "mcp", id: "agent" };
function setup() {
  const state = emptyWorkspace();
  state.projects.push({
    id: "project",
    name: "Proyecto",
    rootLabel: "project",
    connectorId: "device",
    createdAt: new Date().toISOString(),
  });
  const e = new Engine(state);
  const s = e.createSession(owner, "project", "Contador", "Necesito un contador.");
  return { state, e, s };
}
const base = (sessionId: string) => ({
  sessionId,
  kind: "mind_map" as const,
  title: "Exploración",
  nodes: [
    { id: "root", label: "Contador" },
    { id: "ui", label: "Pantalla", group: "interfaz" },
  ],
  edges: [{ from: "root", to: "ui", label: "incluye" }],
});

describe("visualInput", () => {
  it("rechaza HTML y URLs activas en textos", () => {
    const { s } = setup();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        nodes: [{ id: "a", label: "<script>alert(1)</script>" }],
        edges: [],
      }),
    ).toThrow();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        nodes: [{ id: "a", label: "javascript:alert(1)" }],
        edges: [],
      }),
    ).toThrow();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        title: "<img src=x onerror=alert(1)>",
      }),
    ).toThrow();
  });
  it("rechaza ids duplicados y aristas huérfanas", () => {
    const { s } = setup();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        nodes: [
          { id: "a", label: "Uno" },
          { id: "a", label: "Dos" },
        ],
        edges: [],
      }),
    ).toThrow();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        edges: [{ from: "root", to: "fantasma" }],
      }),
    ).toThrow();
  });
  it("rechaza exceso de nodos, aristas y etiquetas largas", () => {
    const { s } = setup();
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `N${i}` }));
    expect(() =>
      visualInput.parse({ ...base(s.id), nodes: many(61), edges: [] }),
    ).toThrow();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        nodes: many(2),
        edges: Array.from({ length: 121 }, (_, i) => ({
          id: `e${i}`,
          from: "n0",
          to: "n1",
        })),
      }),
    ).toThrow();
    expect(() =>
      visualInput.parse({
        ...base(s.id),
        nodes: [{ id: "a", label: "x".repeat(81) }],
        edges: [],
      }),
    ).toThrow();
  });
});

describe("upsertVisual", () => {
  it("crea v1 y actualiza por id con v2 solo si cambia el contenido", () => {
    const { state, e, s } = setup();
    const v1 = e.upsertVisual(mcp, base(s.id));
    expect(v1).toMatchObject({ version: 1, revision: 1, sessionId: s.id });
    expect(v1.digest).toHaveLength(64);
    const same = e.upsertVisual(mcp, { ...base(s.id), id: v1.id });
    expect(same).toMatchObject({ version: 1, revision: 2 });
    const changed = e.upsertVisual(mcp, {
      ...base(s.id),
      id: v1.id,
      nodes: [
        { id: "root", label: "Contador" },
        { id: "ui", label: "Pantalla v2", group: "interfaz" },
      ],
    });
    expect(changed).toMatchObject({ version: 2, revision: 3 });
    expect(state.visuals).toHaveLength(1);
    expect(state.visuals[0].version).toBe(2);
  });
  it("respeta expectedRevision y rechaza sesión inexistente y otra credencial", () => {
    const { e, s } = setup();
    const v1 = e.upsertVisual(mcp, base(s.id));
    expect(() =>
      e.upsertVisual(mcp, { ...base(s.id), id: v1.id, expectedRevision: 99 }),
    ).toThrowError(expect.objectContaining({ status: 409 }));
    expect(() => e.upsertVisual(mcp, base("no-existe"))).toThrowError(
      expect.objectContaining({ status: 404 }),
    );
    expect(() =>
      e.upsertVisual({ role: "connector", id: "device" }, base(s.id)),
    ).toThrow(DomainError);
  });
  it("limita a 20 visuals por sesión", () => {
    const { state, e, s } = setup();
    for (let i = 0; i < 20; i++)
      e.upsertVisual(mcp, { ...base(s.id), title: `V${i}` });
    expect(state.visuals.filter((v) => v.sessionId === s.id)).toHaveLength(20);
    expect(() => e.upsertVisual(mcp, base(s.id))).toThrowError(
      expect.objectContaining({ status: 409 }),
    );
  });
  it("no cambia digest, fase ni aprobaciones del plan (invariante engine.test)", () => {
    const { e, s } = setup();
    e.propose(mcp, s.id, proposal);
    const before = currentVersion(s)!;
    e.decide(owner, s.id, "approach", before.version, before.digest, "approved", "ok");
    const phase = s.phase,
      approvals = structuredClone(s.approvals);
    const visual = e.upsertVisual(mcp, {
      ...base(s.id),
      kind: "architecture_diagram",
      proposalVersion: before.version,
    });
    expect(visual.proposalVersion).toBe(before.version);
    e.upsertVisual(mcp, { ...base(s.id), id: visual.id, title: "Otro título" });
    expect(currentVersion(s)?.digest).toBe(before.digest);
    expect(currentVersion(s)?.version).toBe(before.version);
    expect(s.phase).toBe(phase);
    expect(s.approvals).toEqual(approvals);
    expect(e.approved(s, "approach")).toBe(true);
  });
});
