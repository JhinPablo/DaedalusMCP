import { z } from "zod";

export const usageWindowSchema = z.object({
  status: z.string().min(1).max(40),
  usedPercent: z.number().min(0).max(100),
  remainingPercent: z.number().min(0).max(100),
  resetsAt: z.string().min(1).max(80),
});
export const usageWindowsSchema = z.object({
  rolling: usageWindowSchema,
  weekly: usageWindowSchema,
  monthly: usageWindowSchema,
});
export const usageLocalSchema = z.object({
  sessions: z.number(),
  prompts: z.number(),
  cost: z.number(),
  tokens: z.object({
    input: z.number(),
    output: z.number(),
    reasoning: z.number(),
    cacheRead: z.number(),
  }),
  models: z.array(
    z.object({
      id: z.string(),
      providerID: z.string(),
      variant: z.string().optional(),
      steps: z.number(),
      cost: z.number(),
    }),
  ),
});
export const usageSnapshotSchema = z.object({
  connected: z.boolean(),
  updatedAt: z.string().min(1).max(80),
  lastAttemptAt: z.string().min(1).max(80),
  error: z.string().max(2000).optional(),
  windows: usageWindowsSchema.nullable(),
  local: usageLocalSchema.optional(),
});
export type UsageWindow = z.infer<typeof usageWindowSchema>;
export type UsageSnapshot = z.infer<typeof usageSnapshotSchema>;

export const modelOptionSchema = z.object({
  id: z.string().min(1).max(200),
  providerID: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  variants: z.array(z.string().min(1).max(40)).max(12),
  cost: z.object({ input: z.number(), output: z.number() }).optional(),
});
export type ModelOption = z.infer<typeof modelOptionSchema>;
export interface EngineSelection {
  model: string;
  variant?: string;
  updatedAt: string;
  updatedBy?: string;
}
export const engineSelectionInput = z.object({
  model: z.string().min(1).max(200),
  variant: z.string().min(1).max(40).optional(),
});

export const taskInput = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  title: z.string().min(1).max(200),
  prompt: z
    .string()
    .min(1)
    .max(30000)
    .describe(
      "Instrucción imperativa de implementación y verificación para Codex, ejecutada solo después de la aprobación humana; no es un encargo de volver a planear.",
    ),
  dependsOn: z.array(z.string()).max(30).default([]),
  acceptance: z.array(z.string().min(1).max(1000)).min(1).max(20),
  skills: z.array(z.string()).max(20).default([]),
  areas: z.array(z.string()).max(30).default([]),
});
export const proposalInput = z.object({
  objective: z.string().min(1).max(3000),
  scope: z.string().min(1).max(5000),
  alternatives: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        explanation: z.string().min(1).max(3000),
        tradeoffs: z.string().min(1).max(3000),
      }),
    )
    .min(2)
    .max(5),
  recommendation: z.string().min(1).max(5000),
  critique: z.string().min(1).max(6000),
  prompt: z
    .string()
    .min(1)
    .max(30000)
    .describe(
      "Prompt final que Codex debe ejecutar una vez aprobado. Ordena implementar y verificar; no incluyas instrucciones para esperar otra aprobación o solo entregar planes.",
    ),
  tasks: z.array(taskInput).min(1).max(30),
});
export type Proposal = z.infer<typeof proposalInput>;
const hasHtml = (s: string) =>
  /<\s*\/?\s*[a-z!/]/i.test(s) ||
  /javascript\s*:/i.test(s) ||
  /\bon[a-z]+\s*=/i.test(s);
const safeVisualText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !hasHtml(s), "Texto con HTML o URL activa no permitido.");
export const visualKindSchema = z.enum([
  "concept_map",
  "mind_map",
  "architecture_diagram",
]);
export type VisualKind = z.infer<typeof visualKindSchema>;
export const visualPositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export const visualNodeSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  label: safeVisualText(80),
  detail: z
    .string()
    .max(500)
    .refine((s) => !hasHtml(s), "Detalle con HTML o URL activa no permitido.")
    .optional(),
  group: safeVisualText(60).optional(),
  position: visualPositionSchema.optional(),
});
export const visualEdgeInputSchema = z.object({
  id: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/)
    .optional(),
  from: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  to: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  label: safeVisualText(80).optional(),
  directed: z.boolean().optional(),
});
export const MAX_VISUALS_PER_SESSION = 20;
export const MAX_VISUAL_BYTES = 256 * 1024;
export const visualInput = z
  .object({
    sessionId: z.string().min(1).max(100),
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .optional(),
    kind: visualKindSchema,
    title: safeVisualText(120).optional(),
    nodes: z.array(visualNodeSchema).min(1).max(60),
    edges: z.array(visualEdgeInputSchema).max(120).default([]),
    payload: z.record(z.string(), z.unknown()).optional(),
    expectedRevision: z.number().int().positive().optional(),
    proposalVersion: z.number().int().positive().optional(),
  })
  .superRefine((v, ctx) => {
    const ids = new Set<string>();
    for (const n of v.nodes) {
      if (ids.has(n.id))
        ctx.addIssue({
          code: "custom",
          path: ["nodes"],
          message: `Nodo duplicado: ${n.id}`,
        });
      ids.add(n.id);
    }
    const edgeIds = new Set<string>();
    for (const e of v.edges) {
      if (e.id) {
        if (edgeIds.has(e.id))
          ctx.addIssue({
            code: "custom",
            path: ["edges"],
            message: `Arista duplicada: ${e.id}`,
          });
        edgeIds.add(e.id);
      }
      if (!ids.has(e.from))
        ctx.addIssue({
          code: "custom",
          path: ["edges"],
          message: `Arista desde nodo inexistente: ${e.from}`,
        });
      if (!ids.has(e.to))
        ctx.addIssue({
          code: "custom",
          path: ["edges"],
          message: `Arista hacia nodo inexistente: ${e.to}`,
        });
    }
    if (new TextEncoder().encode(JSON.stringify(v)).byteLength > MAX_VISUAL_BYTES)
      ctx.addIssue({
        code: "custom",
        message: "Visual demasiado grande (máx. 256 KiB serializado).",
      });
  });
export type VisualInput = z.infer<typeof visualInput>;
export type VisualNode = z.infer<typeof visualNodeSchema>;
export interface VisualEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  directed?: boolean;
}
export interface SessionVisual {
  id: string;
  sessionId: string;
  kind: VisualKind;
  title: string;
  version: number;
  revision: number;
  digest: string;
  proposalVersion?: number;
  nodes: VisualNode[];
  edges: VisualEdge[];
  payload?: Record<string, unknown>;
  source: Role;
  createdBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}
export type Task = z.infer<typeof taskInput> & {
  status: "pending" | "running" | "completed" | "failed";
  runId?: string;
};
export type RunStatus =
  | "queued"
  | "running"
  | "waiting_permission"
  | "completed"
  | "failed"
  | "cancelled"
  | "uncertain";
export type Phase =
  | "idea"
  | "planning"
  | "approach"
  | "plan"
  | "executing"
  | "review"
  | "completed"
  | "paused"
  | "cancelled";
export interface Project {
  id: string;
  name: string;
  rootLabel: string;
  connectorId: string;
  createdAt: string;
}
export interface IdeaNode {
  id: string;
  taskId?: string;
  parentId?: string;
  kind: "idea" | "alternative" | "critique" | "prompt" | "task" | "review";
  title: string;
  content: string;
  collapsed?: boolean;
}
export interface PromptVersion {
  version: number;
  digest: string;
  proposal: Proposal;
  createdAt: string;
}
export interface Approval {
  id: string;
  milestone: "approach" | "execution";
  version: number;
  digest: string;
  decision: "approved" | "rejected" | "changes";
  explanation: string;
  createdAt: string;
}
export interface Artifact {
  id: string;
  runId: string;
  name: string;
  key: string;
  mediaType: string;
  size: number;
  createdAt: string;
  storage?: "cloud" | "local";
  localPath?: string;
}
export interface ReleaseCandidate {
  kind?: "agents" | "bootstrap" | "repository";
  fingerprint?: string;
  id: string;
  sessionId: string;
  repository: string;
  branch: string;
  commit: string;
  baseCommit: string;
  tree: string;
  prNumber?: number;
  prUrl?: string;
  artifactDigest?: string;
  artifactId?: string;
  ciRunId?: string;
  checks: "pending" | "passed" | "failed";
  previewUrl?: string;
  status:
    | "preparing"
    | "testing"
    | "ready"
    | "approved"
    | "publishing"
    | "published"
    | "superseded"
    | "failed"
    | "uncertain"
    | "rolled_back";
  createdAt: string;
  updatedAt: string;
  approval?: { ownerId: string; at: string; fingerprint: string };
  mergedCommit?: string;
  workerVersion?: string;
  previousVersion?: string;
  error?: string;
}
export interface AgentRun {
  preflightFailure?: boolean;
  model?: string;
  id: string;
  sessionId: string;
  projectId: string;
  kind: "planning" | "task" | "review";
  taskId?: string;
  status: RunStatus;
  connectorId?: string;
  prompt: string;
  skills: string[];
  approvedDigest?: string;
  approvedVersion?: number;
  returnPhase?: Phase;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  output: string;
  error?: string;
  externalSessionId?: string;
  worktree?: string;
  branch?: string;
  baseCommit?: string;
  changes?: string;
}
export interface PermissionRequest {
  id: string;
  runId: string;
  method: string;
  description: string;
  details: unknown;
  decision?: "accept" | "decline";
  answers?: Record<string, string[]>;
  createdAt: string;
}
export interface Event {
  id: string;
  at: string;
  sessionId?: string;
  runId?: string;
  type: string;
  message: string;
}
export const MAX_CHAT_IMAGES = 4;
/** Tope por imagen (bytes decodificados aprox.) y total por mensaje. */
export const MAX_IMAGE_BYTES = 350 * 1024;
export const MAX_IMAGES_TOTAL_BYTES = 900 * 1024;
export const CHAT_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;
export const chatImageMimeSchema = z.enum(CHAT_IMAGE_MIME_TYPES);
export type ChatImageMimeType = (typeof CHAT_IMAGE_MIME_TYPES)[number];
/** Longitud aprox. de bytes decodificados de un dataUrl base64. */
export const dataUrlApproxBytes = (dataUrl: string): number => {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
};
export const chatImageSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(120),
    mimeType: chatImageMimeSchema,
    dataUrl: z.string().min(1).max(520000),
    width: z.number().int().positive().max(10000).optional(),
    height: z.number().int().positive().max(10000).optional(),
  })
  .superRefine((img, ctx) => {
    const prefix = `data:${img.mimeType};base64,`;
    if (!img.dataUrl.startsWith(prefix))
      ctx.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "El dataUrl no coincide con el mimeType indicado.",
      });
    else if (!/^[A-Za-z0-9+/=\s]+$/.test(img.dataUrl.slice(prefix.length)))
      ctx.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "El dataUrl no es base64 válido.",
      });
    if (dataUrlApproxBytes(img.dataUrl) > MAX_IMAGE_BYTES)
      ctx.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "La imagen supera el tamaño máximo por imagen.",
      });
  });
export const chatImagesSchema = z
  .array(chatImageSchema)
  .max(MAX_CHAT_IMAGES)
  .superRefine((imgs, ctx) => {
    const total = imgs.reduce((n, i) => n + dataUrlApproxBytes(i.dataUrl), 0);
    if (total > MAX_IMAGES_TOTAL_BYTES)
      ctx.addIssue({
        code: "custom",
        message: "Las imágenes superan el tamaño máximo total por mensaje.",
      });
  });
export type ChatImage = z.infer<typeof chatImageSchema>;
export interface ConversationMessage {
  model?: string;
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** Follow-up enviado con una ejecución activa: en cola para el siguiente ciclo. */
  queued?: boolean;
  /** Adjuntos de imagen (v1: el planificador no ve los píxeles, solo una nota textual). */
  images?: ChatImage[];
}
export interface Session {
  id: string;
  projectId: string;
  title: string;
  phase: Phase;
  nodes: IdeaNode[];
  messages: ConversationMessage[];
  versions: PromptVersion[];
  approvals: Approval[];
  tasks: Task[];
  createdAt: string;
  updatedAt?: string;
  archivedAt?: string | null;
  deletedAt?: string | null;
  pinnedAt?: string | null;
}
export interface ConnectorInfo {
  id: string;
  name: string;
  lastSeen: string;
  codex: boolean;
  opencode: boolean;
  planning?: boolean;
  planningModel?: string;
  model?: string;
  modelVariant?: string;
  error?: string;
  usage?: UsageSnapshot;
  models?: ModelOption[];
}
export interface Credential {
  id: string;
  label: string;
  role: "connector" | "mcp" | "ci" | "publisher";
  hash: string;
  createdAt: string;
  revokedAt?: string;
}
export interface Workspace {
  migrationId?: string;
  schemaVersion: 1;
  revision: number;
  engines?: { opencode?: EngineSelection };
  projects: Project[];
  sessions: Session[];
  runs: AgentRun[];
  permissions: PermissionRequest[];
  artifacts: Artifact[];
  events: Event[];
  connectors: ConnectorInfo[];
  credentials: Credential[];
  releases: ReleaseCandidate[];
  visuals: SessionVisual[];
}
export type Role = "owner" | "connector" | "mcp" | "ci" | "migration" | "publisher" | "maintenance";
export interface Principal {
  role: Role;
  id: string;
}
export const emptyWorkspace = (): Workspace => ({
  schemaVersion: 1,
  revision: 0,
  projects: [],
  sessions: [],
  runs: [],
  permissions: [],
  artifacts: [],
  events: [],
  connectors: [],
  credentials: [],
  releases: [],
  visuals: [],
});
export const sessionActivityAt = (s: Session): string =>
  s.updatedAt || s.messages.at(-1)?.createdAt || s.createdAt;
export const sessionLastUserPreview = (s: Session): string =>
  [...s.messages].reverse().find((m) => m.role === "user")?.content ?? "";
export const isSessionActive = (s: Session) => !s.archivedAt && !s.deletedAt;
export const normalizeSession = (s: Session): Session => ({
  ...s,
  updatedAt: s.updatedAt || s.messages?.at(-1)?.createdAt || s.createdAt,
  archivedAt: s.archivedAt ?? null,
  deletedAt: s.deletedAt ?? null,
  pinnedAt: s.pinnedAt ?? null,
});
export const normalizeWorkspace = (state: Workspace): Workspace => ({
  ...state,
  releases: state.releases ?? [],
  visuals: state.visuals ?? [],
  sessions: (state.sessions ?? []).map(normalizeSession),
});
export const activeStatuses: RunStatus[] = [
  "queued",
  "running",
  "waiting_permission",
  "uncertain",
];
export const terminalStatuses: RunStatus[] = ["completed", "failed", "cancelled"];
export const currentVersion = (s: Session) => s.versions.at(-1);
