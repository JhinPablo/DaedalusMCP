import { describe, expect, it } from "vitest";
import { Engine } from "../src/shared/engine";
import {
  chatImageSchema,
  chatImagesSchema,
  emptyWorkspace,
  type ChatImage,
  type Workspace,
} from "../src/shared/model";

const owner = { role: "owner" as const, id: "owner" };
const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64");
const image = (over: Partial<ChatImage> = {}): ChatImage => ({
  id: "img-1",
  name: "captura.png",
  mimeType: "image/png",
  dataUrl: `data:image/png;base64,${b64(60)}`,
  width: 800,
  height: 600,
  ...over,
});

function seeded(): { state: Workspace; engine: Engine } {
  const state = emptyWorkspace();
  const at = new Date().toISOString();
  state.projects.push({
    id: "p1",
    name: "Proyecto",
    rootLabel: "p",
    connectorId: "c1",
    createdAt: at,
  });
  return { state, engine: new Engine(state) };
}

describe("chat images: validación de esquema", () => {
  it("acepta una imagen coherente", () => {
    expect(chatImageSchema.safeParse(image()).success).toBe(true);
  });
  it("rechaza mime no imagen y dataUrl incoherente", () => {
    expect(chatImageSchema.safeParse(image({ mimeType: "text/plain" as ChatImage["mimeType"], dataUrl: "data:text/plain;base64,AAAA" })).success).toBe(false);
    expect(chatImageSchema.safeParse(image({ mimeType: "image/jpeg" })).success).toBe(false);
  });
  it("rechaza exceso de count y de tamaño por imagen", () => {
    expect(chatImagesSchema.safeParse([image(), image({ id: "2" }), image({ id: "3" }), image({ id: "4" }), image({ id: "5" })]).success).toBe(false);
    const big = image({ dataUrl: `data:image/png;base64,${b64(400 * 1024)}` });
    expect(chatImageSchema.safeParse(big).success).toBe(false);
  });
});

describe("chat images: engine persiste y no toca el digest", () => {
  it("mensaje nuevo solo con imagen persiste adjuntos", () => {
    const { state, engine } = seeded();
    const r = engine.sendChat(owner, {
      projectId: "p1",
      message: "",
      images: [image()],
      newSession: true,
    });
    const last = r.session.messages.at(-1)!;
    expect(last.content).toBe("");
    expect(last.images).toHaveLength(1);
    expect(last.images?.[0].name).toBe("captura.png");
    expect(state.sessions).toHaveLength(1);
  });
  it("follow-up en cola persiste adjuntos", () => {
    const { engine } = seeded();
    const r1 = engine.sendChat(owner, {
      projectId: "p1",
      message: "Primera idea",
      newSession: true,
    });
    // Hay un run de planeación activo (queued) en la sesión.
    const r2 = engine.sendChat(owner, {
      sessionId: r1.session.id,
      message: "Captura del error",
      images: [image({ id: "img-2", name: "error.jpg", mimeType: "image/jpeg", dataUrl: `data:image/jpeg;base64,${b64(40)}` })],
    });
    expect(r2.queued).toBe(true);
    const queued = r2.session.messages.at(-1)!;
    expect(queued.queued).toBe(true);
    expect(queued.images?.[0].name).toBe("error.jpg");
  });
  it("rechaza mime no imagen / dataUrl incoherente / exceso", () => {
    const { engine } = seeded();
    expect(() =>
      engine.sendChat(owner, {
        projectId: "p1",
        message: "hola",
        newSession: true,
        images: [image({ mimeType: "image/jpeg" })],
      }),
    ).toThrow(/dataUrl no coincide/);
    expect(() =>
      engine.sendChat(owner, {
        projectId: "p1",
        message: "hola",
        newSession: true,
        images: [image(), image({ id: "2" }), image({ id: "3" }), image({ id: "4" }), image({ id: "5" })],
      }),
    ).toThrow();
    expect(() =>
      engine.sendChat(owner, { projectId: "p1", message: "", newSession: true }),
    ).toThrow(/vacío/);
  });
  it("adjuntar no cambia el digest de la proposal vigente; el prompt solo referencia nombres", () => {
    const { engine } = seeded();
    const r1 = engine.sendChat(owner, {
      projectId: "p1",
      message: "Idea inicial",
      newSession: true,
    });
    const s = r1.session;
    if (r1.run) r1.run.status = "cancelled";
    // Simula proposal vigente: empuja una versión con su digest.
    const proposal = {
      objective: "o",
      scope: "s",
      alternatives: [
        { title: "A", explanation: "e", tradeoffs: "t" },
        { title: "B", explanation: "e", tradeoffs: "t" },
      ],
      recommendation: "r",
      critique: "c",
      prompt: "p",
      tasks: [{ id: "t1", title: "T", prompt: "hacer", acceptance: ["ok"] }],
    };
    const v = engine.propose(
      { role: "mcp", id: "mcp" },
      s.id,
      proposal,
    );
    const before = v.digest;
    const run = engine.plan(owner, s.id, "con captura", true, [image()]);
    const last = s.messages.at(-1)!;
    expect(last.images).toHaveLength(1);
    expect(s.versions.at(-1)!.digest).toBe(before);
    // El contexto de planeación referencia nombres, nunca dataUrls.
    expect(run.prompt).toContain("[adjunta 1 imagen(es): captura.png]");
    expect(run.prompt).not.toContain("data:image/png;base64");
  });
});
