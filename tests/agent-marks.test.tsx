import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentMark, PersonMark, agentColor, agentPattern } from "../src/web/AgentMark";
import {
  AddIcon,
  ChevronIcon,
  CopyIcon,
  DeleteIcon,
  DoneIcon,
  FileIcon,
  FolderIcon,
  MoreIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  WarningIcon,
} from "../src/web/icons";
import { ActivityLogCard } from "../src/web/ActivityCard";
import { AgentSwarmView } from "../src/web/AgentViews";
import { Button } from "../src/web/Button";
import { emptyWorkspace, type Session, type Workspace } from "../src/shared/model";

describe("AgentMark", () => {
  it("patrón espejado determinista con >=5 activos y mismo color por id", () => {
    for (const id of ["planner:s1", "builder:s1", "reviewer:s2", "x"]) {
      const p = agentPattern(id);
      expect(p).toEqual(agentPattern(id));
      expect(p.flat().filter(Boolean).length).toBeGreaterThanOrEqual(5);
      for (let r = 0; r < 3; r++) expect(p[r][0]).toBe(p[r][2]);
      expect(agentColor(id)).toBe(agentColor(id));
    }
    expect(agentColor("planner:s1")).not.toBe(agentColor("otro-id-muy-distinto"));
  });
  it("SSR: role img con nombre, working solo clase/animación, PersonMark 9/9", () => {
    const html = renderToStaticMarkup(<AgentMark id="builder:s1" label="Constructor" working />);
    expect(html).toContain('role="img"');
    expect(html).toContain("Constructor");
    expect(html).toContain("aui-agent-mark-cell");
    const plain = renderToStaticMarkup(<AgentMark id="builder:s1" label="Constructor" />);
    expect(plain).not.toContain("aui-agent-mark-cell");
    const person = renderToStaticMarkup(<PersonMark label="Tú" />);
    expect((person.match(/<rect/g) ?? []).length).toBe(9);
    expect(person).toContain("var(--aui-ink)");
  });
});

describe("iconos inline", () => {
  it("renderizan width/height según size", () => {
    const cases = [
      <SearchIcon size={14} />,
      <AddIcon size={16} />,
      <CopyIcon size={12} />,
      <SendIcon size={20} />,
      <FolderIcon size={16} />,
      <FileIcon size={16} />,
      <SettingsIcon size={16} />,
      <DeleteIcon size={14} />,
      <MoreIcon size={16} />,
      <DoneIcon size={12} />,
      <WarningIcon size={12} />,
      <ChevronIcon size={16} />,
      <ChevronIcon size={16} orientation="right" />,
    ];
    for (const c of cases) {
      const html = renderToStaticMarkup(c);
      expect(html).toMatch(/width="(12|14|16|20)"/);
      expect(html).toMatch(/height="(12|14|16|20)"/);
      expect(html).toContain('stroke="currentColor"');
      expect(html).toContain('stroke-width="1.5"');
    }
    expect(renderToStaticMarkup(<SearchIcon size={20} />)).toContain('width="20"');
  });
});

const session: Session = {
  id: "s1",
  projectId: "p1",
  title: "Sesión SSR",
  phase: "executing",
  nodes: [],
  messages: [{ id: "m1", role: "user", content: "Hola", createdAt: "2026-01-01T10:00:00.000Z" }],
  versions: [],
  approvals: [],
  tasks: [{ id: "t1", title: "Tarea SSr", prompt: "p", acceptance: ["ok"], skills: [], areas: [], dependsOn: [], status: "running" }],
  createdAt: "2026-01-01T09:00:00.000Z",
};
const ws: Workspace = {
  ...emptyWorkspace(),
  sessions: [session],
  runs: [
    {
      id: "r-plan", sessionId: "s1", projectId: "p1", kind: "planning", status: "completed",
      prompt: "p", skills: [], output: "plan", model: "m1", createdAt: "2026-01-01T10:01:00.000Z",
    },
    {
      id: "r-task", sessionId: "s1", projectId: "p1", kind: "task", taskId: "t1", status: "running",
      prompt: "p", skills: [], output: "", model: "m2", createdAt: "2026-01-01T10:02:00.000Z",
    },
  ],
};

describe("SSR Activity + Swarm + Button", () => {
  it("log colapsado por defecto: solo cabecera; abierto muestra secciones", () => {
    const closed = renderToStaticMarkup(<ActivityLogCard state={ws} session={session} />);
    expect(closed).toContain("Activity");
    expect(closed).toContain('aria-expanded="false"');
    const open = renderToStaticMarkup(
      <ActivityLogCard state={ws} session={session} defaultOpen />,
    );
    expect(open).toContain("Plan");
    expect(open).toContain("Build");
    expect(open).toContain("events");
  });
  it("Swarm SSR con conteos reales y vacío honesto", () => {
    const html = renderToStaticMarkup(<AgentSwarmView state={ws} />);
    expect(html).toContain("agents");
    expect(html).toContain("sub-agents");
    expect(html).toContain("Sesión SSR");
    expect(html).not.toMatch(/\$\d/);
    const empty = renderToStaticMarkup(<AgentSwarmView state={{ ...emptyWorkspace(), sessions: [session] }} />);
    expect(empty).toContain("Sin agentes en ejecución todavía");
  });
  it("Button loading: disabled + aria-busy conservando etiqueta", () => {
    const html = renderToStaticMarkup(
      <Button variant="primary" size="sm" loading>
        Guardar
      </Button>,
    );
    expect(html).toContain("Guardar");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("disabled");
    expect(html).toContain("aui-btn-shimmer");
  });
});
