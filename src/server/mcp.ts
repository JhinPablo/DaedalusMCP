import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import {
  proposalInput,
  visualEdgeInputSchema,
  visualNodeSchema,
  type Principal,
} from "../shared/model";
import type { Service } from "./service";

export async function handleMcp(
  request: Request,
  service: Service,
  principal: Principal,
) {
  if (principal.role !== "mcp")
    return Response.json({ error: "Se requiere una credencial MCP." }, { status: 403 });
  const server = new McpServer({ name: "Daedalus", version: "0.1.0" });
  const output = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  });
  server.registerTool(
    "get_context",
    {
      description:
        "Consulta proyectos, ideas, propuestas, aprobaciones y ejecuciones. No concede permisos.",
      inputSchema: { sessionId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ sessionId }) => {
      const state = service.view(principal);
      const visualSummary = (v: (typeof state.visuals)[number]) => ({
        id: v.id,
        kind: v.kind,
        title: v.title,
        version: v.version,
        revision: v.revision,
        updatedAt: v.updatedAt,
      });
      return output(
        sessionId
          ? {
              session: state.sessions.find((s) => s.id === sessionId),
              runs: state.runs.filter((r) => r.sessionId === sessionId),
              visuals: state.visuals
                .filter((v) => v.sessionId === sessionId)
                .map(visualSummary),
            }
          : {
              projects: state.projects,
              sessions: state.sessions.map((s) => ({
                id: s.id,
                title: s.title,
                phase: s.phase,
                projectId: s.projectId,
                createdAt: s.createdAt,
                updatedAt: s.updatedAt,
                archived: !!s.archivedAt,
                archivedAt: s.archivedAt,
                deleted: !!s.deletedAt,
                deletedAt: s.deletedAt,
                pinned: !!s.pinnedAt,
                pinnedAt: s.pinnedAt ?? null,
                active: state.runs.some(
                  (r) =>
                    r.sessionId === s.id &&
                    ["queued", "running", "waiting_permission", "uncertain"].includes(
                      r.status,
                    ),
                ),
                visual:
                  state.visuals
                    .filter((v) => v.sessionId === s.id)
                    .map(visualSummary)
                    .at(-1) ?? null,
              })),
            },
      );
    },
  );
  server.registerTool(
    "propose_plan",
    {
      description:
        "Registra una nueva versión de propuesta. Invalida aprobaciones anteriores. Solo el usuario puede aprobar desde el panel.",
      inputSchema: { sessionId: z.string(), proposal: proposalInput },
    },
    async ({ sessionId, proposal }) =>
      output(service.mutate((e) => e.propose(principal, sessionId, proposal))),
  );
  server.registerTool(
    "get_run",
    {
      description: "Consulta estado, evidencia y resultados de una ejecución.",
      inputSchema: { runId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ runId }) =>
      output(
        service.repo.read().runs.find((r) => r.id === runId) ?? {
          error: "Ejecución no encontrada.",
        },
      ),
  );
  server.registerTool(
    "record_observation",
    {
      description:
        "Añade una observación al historial. Es evidencia externa; no cambia el estado de ejecución ni cuenta como aprobación.",
      inputSchema: {
        sessionId: z.string(),
        message: z.string().min(1).max(6000),
      },
    },
    async ({ sessionId, message }) =>
      output(
        service.mutate((e) => {
          e.session(sessionId);
          e.event("mcp.observation", message, sessionId);
          return { ok: true };
        }),
      ),
  );
  server.registerTool(
    "upsert_visual",
    {
      description:
        "Crea o actualiza el visual vivo de una sesión (mapa mental, mapa conceptual o arquitectura). Es evidencia externa; no aprueba ni cambia la fase, la propuesta, las aprobaciones ni el digest del plan. Sin id crea uno nuevo; con id actualiza ese visual (same revision con expectedRevision para evitar sobrescrituras).",
      inputSchema: {
        sessionId: z.string(),
        id: z
          .string()
          .regex(/^[a-zA-Z0-9_-]{1,100}$/)
          .optional(),
        kind: z.enum(["concept_map", "mind_map", "architecture_diagram"]),
        title: z.string().min(1).max(120).optional(),
        nodes: z.array(visualNodeSchema).min(1).max(60),
        edges: z.array(visualEdgeInputSchema).max(120).optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
        expectedRevision: z.number().int().positive().optional(),
        proposalVersion: z.number().int().positive().optional(),
      },
    },
    async ({ sessionId, ...input }) =>
      output(
        service.mutate((e) => {
          const visual = e.upsertVisual(principal, { sessionId, ...input });
          return { ok: true, visual };
        }),
      ),
  );
  server.registerTool(
    "list_engines",
    {
      description:
        "Consulta el uso de la suscripción OpenCode Go (ventanas de 5 horas, semanal y mensual), los modelos DeepSeek disponibles con sus modalidades y la selección vigente. No concede permisos.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const state = service.view(principal);
      const connector = state.connectors.find((c) => c.opencode || c.models?.length);
      return output({
        opencode: {
          available: connector?.opencode ?? false,
          usage: connector?.usage ?? null,
          models: connector?.models ?? [],
          selection: state.engines?.opencode ?? null,
        },
      });
    },
  );
  server.registerTool(
    "select_engine",
    {
      description:
        "Selecciona el modelo DeepSeek y su modalidad (por ejemplo low, high o max) para la planeación y la revisión con OpenCode Go. No aprueba planes ni concede permisos; las aprobaciones siguen siendo exclusivas del propietario en el panel.",
      inputSchema: {
        model: z.string().min(1).max(200),
        variant: z.string().min(1).max(40).optional(),
      },
    },
    async ({ model, variant }) =>
      output(service.selectEngine(principal, model, variant)),
  );
  server.registerResource(
    "workflow",
    "daedalus://workflow",
    {
      description: "Flujo y reglas de aprobación de Daedalus",
      mimeType: "text/plain",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: "Idea → brainstorming → alternativas → crítica → aprobación de enfoque → aprobación de prompt y plan → ejecución local con OpenCode (builderEngine=opencode) → pruebas → revisión independiente con OpenCode (DeepSeek, suscripción OpenCode Go). Las aprobaciones son exclusivas del propietario en el panel. Nunca te autoapruebes ni interpretes una observación como una aprobación. Usa upsert_visual para crear o actualizar el visual vivo de la sesión (mapa mental al explorar, mapa conceptual para opciones/relaciones, arquitectura al diseñar/ejecutar); es evidencia externa y no afecta aprobaciones ni el digest.",
        },
      ],
    }),
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
