import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "../src/web/Button";

const style = readFileSync("src/web/style.css", "utf8");
const chat = readFileSync("src/web/chat.css", "utf8");
const glass = readFileSync("src/web/glass/glass.css", "utf8");

/** Extrae el bloque de una regla simple `selector { ... }` (sin anidar). */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `regla ${selector}`).not.toBeNull();
  return match![1];
}

describe("tokens --aui-radius", () => {
  it("valores exactos 5/7/10px en style.css", () => {
    expect(style).toMatch(/--aui-radius-sm:\s*5px;/);
    expect(style).toMatch(/--aui-radius:\s*7px;/);
    expect(style).toMatch(/--aui-radius-lg:\s*10px;/);
  });
});

describe("Button por tamaño", () => {
  it("secondary sm renderiza clase sm y su CSS usa var(--aui-radius-sm)", () => {
    const html = renderToStaticMarkup(
      <Button variant="secondary" size="sm" className="history-button">
        Historial
      </Button>,
    );
    expect(html).toContain("aui-btn-secondary");
    expect(html).toContain("aui-btn-sm");
    expect(rule(chat, ".aui-btn-sm")).toContain("border-radius: var(--aui-radius-sm)");
    expect(rule(chat, ".aui-btn-md")).toContain("border-radius: var(--aui-radius)");
    expect(rule(chat, ".aui-btn-lg")).toContain("border-radius: var(--aui-radius-lg)");
  });

  it("en la topbar, la regla legacy no anula el borde AUI (gana :not(.aui-btn))", () => {
    expect(style).toContain(".topbar-right > button:not(.aui-btn)");
  });
});

describe("paneles AUI", () => {
  it(".sheet usa var(--aui-radius-lg) en base y en <=900px, sin 16px/12px", () => {
    expect(rule(style, ".sheet")).toContain("border-radius: var(--aui-radius-lg)");
    expect(style).not.toMatch(/\.sheet\s*\{[^}]*border-radius:\s*(16|12)px/);
    expect(style).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.sheet\s*\{[^}]*border-radius:\s*var\(--aui-radius-lg\)/);
  });

  it("con glass, .sheet tiene un solo borde: el anillo de --glass-edge", () => {
    expect(rule(glass, ".sheet[data-glass]")).toContain("border-color: transparent");
    expect(glass).toContain("box-shadow: var(--glass-edge)");
  });

  it("Composer exterior y cards con sombra usan lg sin borde duplicado", () => {
    expect(rule(chat, ".conversation-main .composer")).toContain(
      "border-radius: var(--aui-radius-lg)",
    );
    expect(rule(chat, ".conversation-main .composer .primary")).toContain(
      "border-radius: var(--aui-radius-sm)",
    );
    for (const selector of [
      ".aui-activity-card",
      ".aui-agent-node",
      ".aui-handoff-card",
      ".aui-swarm-lead",
      ".composer-box",
      ".composer-menu",
    ]) {
      const body = rule(chat, selector);
      expect(body, selector).toContain("border-radius: var(--aui-radius-lg)");
      expect(body, selector).toContain("border: 1px solid transparent");
    }
    expect(rule(chat, ".composer-box:focus-within")).toContain(
      "border-color: var(--aui-border-strong)",
    );
  });
});
