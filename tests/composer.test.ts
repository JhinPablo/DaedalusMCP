import { describe, expect, it } from "vitest";
import { summarizeRunsBetween } from "../src/web/activityLog";
import {
  filterOpencodeGoModels,
  supportsDictation,
} from "../src/web/Composer";
import {
  checkImageLimits,
  extractImageFiles,
  imageFilesFromTransfer,
  sanitizeImageName,
} from "../src/web/imageAttachments";
import type { ChatImage } from "../src/shared/model";
import type { AgentRun, ModelOption } from "../src/shared/model";

const run = (extra: Partial<AgentRun>): AgentRun =>
  ({
    id: "r-" + Math.random().toString(36).slice(2),
    sessionId: "s1",
    kind: "task",
    status: "completed",
    createdAt: "2026-06-01T10:00:00.000Z",
    ...extra,
  }) as AgentRun;

describe("summarizeRunsBetween", () => {
  it("cuenta solo runs terminados dentro de la ventana (from, to]", () => {
    const runs = [
      run({
        finishedAt: "2026-06-01T10:00:30.000Z",
        startedAt: "2026-06-01T10:00:00.000Z",
      }),
      run({
        finishedAt: "2026-06-01T09:00:00.000Z",
        startedAt: "2026-06-01T08:59:00.000Z",
      }),
      run({
        status: "running",
        startedAt: "2026-06-01T10:00:10.000Z",
      }),
    ];
    const s = summarizeRunsBetween(
      runs,
      "2026-06-01T10:00:00.000Z",
      "2026-06-01T10:01:00.000Z",
    );
    expect(s.count).toBe(1);
    expect(s.failed).toBe(false);
    expect(s.durationSeconds).toBe(30);
  });

  it("marca failed si hay un terminado fallido en la ventana", () => {
    const runs = [
      run({
        status: "failed",
        finishedAt: "2026-06-01T10:00:30.000Z",
        startedAt: "2026-06-01T10:00:00.000Z",
      }),
    ];
    const s = summarizeRunsBetween(
      runs,
      "2026-06-01T09:59:00.000Z",
      "2026-06-01T10:01:00.000Z",
    );
    expect(s.count).toBe(1);
    expect(s.failed).toBe(true);
  });

  it("sin timestamps started/finished no inventa duración", () => {
    const runs = [run({ finishedAt: undefined, startedAt: undefined })];
    const s = summarizeRunsBetween(
      runs,
      "2026-06-01T09:00:00.000Z",
      "2026-06-01T11:00:00.000Z",
    );
    expect(s.count).toBe(1);
    expect(s.durationSeconds).toBeNull();
  });

  it("ventana vacía devuelve count 0", () => {
    expect(
      summarizeRunsBetween([], null, "2026-06-01T11:00:00.000Z").count,
    ).toBe(0);
  });
});

describe("filterOpencodeGoModels", () => {
  const models: ModelOption[] = [
    {
      id: "deepseek-v4",
      providerID: "opencode-go",
      name: "DeepSeek V4",
      variants: ["low", "high"],
    },
    {
      id: "otro",
      providerID: "openai",
      name: "Otro",
      variants: ["high"],
    },
    {
      id: "sin-variantes",
      providerID: "opencode-go",
      name: "Sin variantes",
      variants: [],
    },
  ];
  it("solo conserva providerID opencode-go, sin inventar variantes", () => {
    const filtered = filterOpencodeGoModels(models);
    expect(filtered.map((m) => m.id)).toEqual(["deepseek-v4", "sin-variantes"]);
    expect(filtered[0].variants).toEqual(["low", "high"]);
    expect(filtered[1].variants).toEqual([]);
  });
  it("undefined devuelve lista vacía", () => {
    expect(filterOpencodeGoModels(undefined)).toEqual([]);
  });
});

describe("adjuntos de imagen (helpers puros)", () => {
  const img = (name: string): ChatImage => ({
    id: name,
    name,
    mimeType: "image/png",
    dataUrl: "data:image/png;base64," + Buffer.from("x".repeat(30)).toString("base64"),
  });
  it("extrae solo ficheros imagen e ignora texto y otros tipos", () => {
    const files = extractImageFiles([
      { type: "image/png", name: "a.png" },
      { type: "text/plain", name: "nota.txt" },
      { type: "image/jpeg", name: "b.jpg" },
      null,
      undefined,
      { name: "sin-tipo" },
    ]);
    expect(files.map((f) => f.name)).toEqual(["a.png", "b.jpg"]);
    expect(extractImageFiles(null)).toEqual([]);
    expect(extractImageFiles(undefined)).toEqual([]);
  });
  it("desde clipboard items file/image, ignora items de texto", () => {
    const png = { type: "image/png", name: "pegada.png" };
    const got = imageFilesFromTransfer({
      items: [
        { kind: "string", type: "text/plain", getAsFile: () => null },
        { kind: "file", type: "image/png", getAsFile: () => png },
        { kind: "file", type: "text/plain", getAsFile: () => ({ type: "text/plain" }) },
      ],
      files: [],
    });
    expect(got).toEqual([png]);
  });
  it("sanea y trunca nombres a 120 chars", () => {
    expect(sanitizeImageName('a/b\\c:d*e?f"g<h>i|j.png')).toBe("a-b-c-d-e-f-g-h-i-j.png");
    expect(sanitizeImageName("x".repeat(200)).length).toBe(120);
    expect(sanitizeImageName("")).toBe("imagen");
    expect(sanitizeImageName(undefined)).toBe("imagen");
  });
  it("aplica topes de count y tamaño", () => {
    expect(checkImageLimits([img("1"), img("2"), img("3"), img("4")], [10])).toContain("Máximo 4");
    expect(checkImageLimits([], [400 * 1024])).toContain("supera el máximo");
    expect(checkImageLimits([], [10, 10])).toBeNull();
  });
});

describe("supportsDictation", () => {
  it("sin API devuelve false", () => {
    expect(supportsDictation(undefined)).toBe(false);
    expect(supportsDictation(null)).toBe(false);
    expect(supportsDictation({})).toBe(false);
  });
  it("con SpeechRecognition o webkit devuelve true", () => {
    expect(supportsDictation({ SpeechRecognition: function () {} })).toBe(true);
    expect(
      supportsDictation({ webkitSpeechRecognition: function () {} }),
    ).toBe(true);
  });
});
