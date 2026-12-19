import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VisualPanel } from "../src/web/VisualPanel";
import type { SessionVisual } from "../src/shared/model";

const hostile: SessionVisual = {
  id: "v1",
  sessionId: "s1",
  kind: "concept_map",
  title: "<script>alert(1)</script>",
  version: 2,
  revision: 3,
  digest: "d".repeat(64),
  nodes: [
    { id: "a", label: "<img src=x onerror=alert(1)>", group: "g" },
    { id: "b", label: "<script>bad()</script>" },
  ],
  edges: [{ id: "a-b", from: "a", to: "b", label: "<b>rel</b>" }],
  source: "mcp",
  createdBy: "agent",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

it("muestra etiquetas hostiles escapadas como texto, sin sinks HTML", () => {
  const html = renderToStaticMarkup(<VisualPanel visuals={[hostile]} />);
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain("&lt;img");
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("onerror=alert(1)>");
  expect(html).toContain("v2");
  expect(html).toContain("revisión 3");
});
it("estado vacío reutilizando Empty", () => {
  const html = renderToStaticMarkup(<VisualPanel visuals={[]} />);
  expect(html).toContain("Sin visual todavía");
  expect(html).toContain("upsert_visual");
});
