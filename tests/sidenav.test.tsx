import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidenav, type SidenavProps } from "../src/web/Sidenav";

function props(over: Partial<SidenavProps> = {}): SidenavProps {
  return {
    page: "workshop",
    supportPanel: null,
    showWaiting: false,
    waitingCount: 0,
    pendingCount: 0,
    projects: [
      { id: "p1", name: "Proyecto Uno" },
      { id: "p2", name: "Proyecto Dos" },
    ],
    projectFilter: "",
    onProjectFilterChange: vi.fn(),
    onNav: vi.fn(),
    onOpenSupport: vi.fn(),
    onToggleWaiting: vi.fn(),
    anyOnline: true,
    sessions: [],
    currentId: undefined,
    projectNames: { p1: "Proyecto Uno", p2: "Proyecto Dos" },
    onOpenChat: vi.fn(),
    onNewChat: vi.fn(),
    onChatAction: vi.fn(),
    ...over,
  };
}

describe("Sidenav", () => {
  it("monta un único nav con aria-label Navegación y marca Chats como activo", () => {
    const html = renderToStaticMarkup(<Sidenav {...props()} />);
    expect(html).toContain('aria-label="Navegación"');
    expect(html).toContain("sidenav sidebar");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Chats");
    expect(html).not.toContain("icon-rail");
    // Destinos secundarios y primarios sin perder ninguno del rail anterior.
    for (const label of [
      "Publicaciones",
      "Consola",
      "Biblioteca de skills",
      "Conexiones",
    ]) {
      expect(html).toContain(label);
    }
    // Ejecución/Visual/Agentes fuera de la sidenav (viven en el work area/chat).
    for (const label of ["Ejecución", "Visual", "Agentes"]) {
      expect(html).not.toContain(label);
    }
    // Un solo «Tú» accesible (avatar en el brand header; el SVG trae title + aria-label).
    expect(html.match(/aria-label="Tú"/g) ?? []).toHaveLength(1);
  });

  it("sin esperas no hay badge; con esperas hay badge circular con el conteo", () => {
    const none = renderToStaticMarkup(<Sidenav {...props({ waitingCount: 0 })} />);
    expect(none).not.toContain("sidenav-badge");
    expect(none).toContain('aria-label="Te esperan"');

    const some = renderToStaticMarkup(<Sidenav {...props({ waitingCount: 3 })} />);
    expect(some).toContain("sidenav-badge");
    expect(some).toContain(">3<");
    expect(some).toContain('aria-label="Te esperan, 3 en espera"');
  });

  it("Proyectos expandido por defecto con hijos y refleja el filtro seleccionado", () => {
    const html = renderToStaticMarkup(
      <Sidenav {...props({ projectFilter: "p2" })} />,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Todos los proyectos");
    expect(html).toContain("Proyecto Uno");
    expect(html).toContain("Proyecto Dos");
    // Etiqueta secundaria del padre: nombre del proyecto seleccionado.
    expect(html).toContain("Proyecto Dos");
    expect(html).toContain('aria-current="true"');
  });

  it("sin ítem de Ejecución no muestra badge de pendientes", () => {
    const html = renderToStaticMarkup(<Sidenav {...props({ pendingCount: 2 })} />);
    expect(html).not.toContain("Ejecución");
    expect(html).not.toContain(">2<");
  });
});
