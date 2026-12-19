import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  activeStatuses,
  chatImagesSchema,
  currentVersion,
  MAX_VISUALS_PER_SESSION,
  proposalInput,
  sessionActivityAt,
  terminalStatuses,
  visualInput,
  type AgentRun,
  type ChatImage,
  type Principal,
  type Proposal,
  type Session,
  type SessionVisual,
  type VisualKind,
  type Workspace,
} from "./model";
import {
  canRetryPreflight,
  orphanedRunReason,
} from "./run-state";

export class DomainError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const digest = (value: unknown) =>
  bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(value))));
/** Valida adjuntos de chat; devuelve copia limpia o lanza DomainError 400. */
export function validateChatImages(images: ChatImage[] | undefined): ChatImage[] | undefined {
  if (!images || images.length === 0) return undefined;
  const parsed = chatImagesSchema.safeParse(images);
  if (!parsed.success)
    throw new DomainError(
      400,
      parsed.error.issues[0]?.message ?? "Imágenes adjuntas no válidas.",
    );
  return parsed.data;
}
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
export function assertDag(proposal: Proposal) {
  const tasks = new Map(proposal.tasks.map((t) => [t.id, t]));
  if (tasks.size !== proposal.tasks.length)
    throw new DomainError(400, "Los identificadores de tareas deben ser únicos.");
  const visited = new Set<string>(),
    visiting = new Set<string>();
  function visit(key: string) {
    if (visiting.has(key))
      throw new DomainError(400, "El plan contiene dependencias circulares.");
    if (visited.has(key)) return;
    const t = tasks.get(key);
    if (!t) throw new DomainError(400, `Dependencia desconocida: ${key}`);
    visiting.add(key);
    t.dependsOn.forEach(visit);
    visiting.delete(key);
    visited.add(key);
  }
  tasks.forEach((t) => visit(t.id));
}
export class Engine {
  constructor(public state: Workspace) {}
  touch(s: Session) {
    s.updatedAt = now();
  }
  event(type: string, message: string, sessionId?: string, runId?: string) {
    this.state.events.push({
      id: id(),
      at: now(),
      type,
      message,
      sessionId,
      runId,
    });
    this.state.events = this.state.events.slice(-1000);
  }
  owner(p: Principal) {
    if (p.role !== "owner")
      throw new DomainError(403, "Solo el propietario puede tomar esta decisión.");
  }
  upsertVisual(p: Principal, input: unknown): SessionVisual {
    if (!["owner", "mcp"].includes(p.role))
      throw new DomainError(403, "Acceso denegado.");
    const data = visualInput.parse(input);
    const s = this.session(data.sessionId);
    this.state.visuals ??= [];
    const existing = data.id
      ? this.state.visuals.find((v) => v.id === data.id)
      : undefined;
    if (existing && existing.sessionId !== s.id)
      throw new DomainError(409, "El visual ya existe en otra sesión.");
    if (data.expectedRevision !== undefined) {
      if (!existing)
        throw new DomainError(409, "El visual indicado no existe en esta sesión.");
      if (existing.revision !== data.expectedRevision)
        throw new DomainError(
          409,
          `El visual cambió (revisión actual ${existing.revision}); vuelve a leerlo antes de guardarlo.`,
        );
    }
    if (
      !existing &&
      this.state.visuals.filter((v) => v.sessionId === s.id).length >=
        MAX_VISUALS_PER_SESSION
    )
      throw new DomainError(
        409,
        `Límite de ${MAX_VISUALS_PER_SESSION} visuals por sesión alcanzado.`,
      );
    const usedEdgeIds = new Set<string>();
    const edges = data.edges.map((e) => {
      let edgeId = e.id ?? `${e.from}->${e.to}`;
      let suffix = 2;
      while (usedEdgeIds.has(edgeId)) edgeId = `${e.from}->${e.to}#${suffix++}`;
      usedEdgeIds.add(edgeId);
      return { ...e, id: edgeId };
    });
    const title =
      data.title ??
      existing?.title ??
      ({ concept_map: "Mapa conceptual", mind_map: "Mapa mental", architecture_diagram: "Arquitectura" } satisfies Record<VisualKind, string>)[data.kind];
    const visualDigest = digest({
      kind: data.kind,
      title,
      nodes: data.nodes,
      edges,
    });
    const stamp = now();
    const visual: SessionVisual = existing
      ? {
          ...existing,
          kind: data.kind,
          title,
          version:
            visualDigest !== existing.digest ? existing.version + 1 : existing.version,
          revision: existing.revision + 1,
          digest: visualDigest,
          proposalVersion:
            data.proposalVersion ?? currentVersion(s)?.version ?? existing.proposalVersion,
          nodes: data.nodes,
          edges,
          payload: data.payload ?? existing.payload,
          source: p.role,
          updatedBy: p.id,
          updatedAt: stamp,
        }
      : {
          id: data.id ?? id(),
          sessionId: s.id,
          kind: data.kind,
          title,
          version: 1,
          revision: 1,
          digest: visualDigest,
          proposalVersion: data.proposalVersion ?? currentVersion(s)?.version,
          nodes: data.nodes,
          edges,
          payload: data.payload,
          source: p.role,
          createdBy: p.id,
          createdAt: stamp,
          updatedAt: stamp,
        };
    if (existing) {
      const i = this.state.visuals.indexOf(existing);
      this.state.visuals[i] = visual;
    } else this.state.visuals.push(visual);
    this.event(
      "mcp.visual",
      `Visual ${visual.kind} “${visual.title}” v${visual.version}`,
      s.id,
    );
    return visual;
  }
  session(sessionId: string) {
    const s = this.state.sessions.find((s) => s.id === sessionId);
    if (!s) throw new DomainError(404, "Sesión no encontrada.");
    return s;
  }
  run(runId: string) {
    const r = this.state.runs.find((r) => r.id === runId);
    if (!r) throw new DomainError(404, "Ejecución no encontrada.");
    return r;
  }
  idle(s: Session) {
    if (
      this.state.runs.some(
        (r) =>
          r.sessionId === s.id &&
          activeStatuses.includes(r.status) &&
          !orphanedRunReason(this.state, r),
      )
    )
      throw new DomainError(
        409,
        "Detén o reconcilia la ejecución activa antes de cambiar el plan.",
      );
  }
  assigned(p: Principal, r: AgentRun) {
    if (p.role !== "connector" || r.connectorId !== p.id)
      throw new DomainError(403, "La ejecución pertenece a otro conector.");
  }
  queue(
    s: Session,
    kind: AgentRun["kind"],
    prompt: string,
    taskId?: string,
    skills: string[] = [],
  ) {
    const run: AgentRun = {
      id: id(),
      sessionId: s.id,
      projectId: s.projectId,
      kind,
      taskId,
      status: "queued",
      prompt,
      skills,
      approvedDigest: currentVersion(s)?.digest,
      approvedVersion: currentVersion(s)?.version,
      createdAt: now(),
      output: "",
    };
    this.state.runs.push(run);
    this.event(
      "run.queued",
      `${kind === "planning" ? "Planeación" : kind === "review" ? "Revisión final" : "Tarea"} en cola`,
      s.id,
      run.id,
    );
    return run;
  }
  createSession(
    p: Principal,
    projectId: string,
    title: string,
    idea: string,
    images?: ChatImage[],
  ) {
    this.owner(p);
    const validImages = validateChatImages(images);
    if (!this.state.projects.some((x) => x.id === projectId))
      throw new DomainError(404, "Proyecto no registrado por el conector.");
    const stamp = now();
    const s: Session = {
      id: id(),
      projectId,
      title,
      phase: "idea",
      nodes: [{ id: id(), kind: "idea", title, content: idea }],
      messages: [
        {
          id: id(),
          role: "user",
          content: idea,
          createdAt: stamp,
          ...(validImages ? { images: validImages } : {}),
        },
      ],
      versions: [],
      approvals: [],
      tasks: [],
      createdAt: stamp,
      updatedAt: stamp,
      archivedAt: null,
      deletedAt: null,
    };
    this.state.sessions.push(s);
    this.event("session.created", "Idea creada", s.id);
    return s;
  }
  /** Runs activos que de verdad bloquean el chat (no huérfanos). */
  hasActiveRuns(s: Session) {
    return this.state.runs.some(
      (r) =>
        r.sessionId === s.id &&
        activeStatuses.includes(r.status) &&
        !orphanedRunReason(this.state, r),
    );
  }
  reusableSession(projectId: string) {
    return this.state.sessions
      .filter(
        (s) =>
          s.projectId === projectId && !s.archivedAt && !s.deletedAt,
      )
      .sort(
        (a, b) =>
          Date.parse(sessionActivityAt(b)) -
          Date.parse(sessionActivityAt(a)),
      )
      .at(0);
  }
  renameSession(p: Principal, sessionId: string, title: string) {
    this.owner(p);
    const trimmed = title.trim();
    if (!trimmed) throw new DomainError(400, "El título no puede estar vacío.");
    const s = this.session(sessionId);
    s.title = trimmed.slice(0, 200);
    this.touch(s);
    this.event("session.renamed", `Chat renombrado a “${s.title}”`, s.id);
    return s;
  }
  archiveSession(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    if (s.deletedAt)
      throw new DomainError(409, "El chat está en la papelera; restaúralo primero.");
    s.archivedAt = now();
    this.touch(s);
    this.event("session.archived", "Chat archivado", s.id);
    return s;
  }
  restoreSession(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    s.archivedAt = null;
    s.deletedAt = null;
    this.touch(s);
    this.event("session.restored", "Chat restaurado", s.id);
    return s;
  }
  trashSession(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    s.deletedAt = now();
    this.touch(s);
    this.event("session.trashed", "Chat movido a la papelera", s.id);
    return s;
  }
  pinSession(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    const pinned = !s.pinnedAt;
    s.pinnedAt = pinned ? now() : null;
    this.touch(s);
    this.event(
      pinned ? "session.pinned" : "session.unpinned",
      pinned ? "Chat fijado" : "Chat desfijado",
      s.id,
    );
    return s;
  }
  sendChat(
    p: Principal,
    input: {
      sessionId?: string;
      projectId?: string;
      message: string;
      newSession?: boolean;
      images?: ChatImage[];
    },
  ) {
    this.owner(p);
    const images = validateChatImages(input.images);
    if (!input.message.trim() && !images?.length)
      throw new DomainError(400, "El mensaje no puede estar vacío sin imágenes adjuntas.");
    let session = input.sessionId
      ? this.session(input.sessionId)
      : undefined;
    let created = false;
    if (session && (session.archivedAt || session.deletedAt))
      throw new DomainError(
        409,
        "Ese chat está archivado o en la papelera. Ábrelo desde el historial y restaúralo si quieres seguir en él.",
      );
    if (!session && !input.newSession) {
      const projectId = input.projectId;
      if (projectId) session = this.reusableSession(projectId);
    }
    if (!session) {
      if (!input.projectId)
        throw new DomainError(
          400,
          "Selecciona un proyecto para esta conversación.",
        );
      session = this.createSession(
        p,
        input.projectId,
        input.message.trim()
          ? input.message.replace(/\s+/g, " ").trim().slice(0, 80)
          : (images?.[0]?.name ?? "Imagen adjunta"),
        input.message,
        images,
      );
      created = true;
    }
    // Un chat viejo con runs huérfanos (conector muerto) no debe secuestrar el
    // mensaje nuevo en una cola eterna: se cierran los huérfanos y sigue el ciclo.
    this.resolveOrphans(session);
    if (this.hasActiveRuns(session)) {
      session.messages.push({
        id: id(),
        role: "user",
        content: input.message,
        createdAt: now(),
        queued: true,
        ...(images ? { images } : {}),
      });
      this.touch(session);
      this.event(
        "session.message_queued",
        "Mensaje añadido al chat en curso; se aplicará en el siguiente ciclo",
        session.id,
      );
      return { session, run: null as AgentRun | null, queued: true, created };
    }
    const run = this.plan(p, session.id, input.message, !created, images);
    return { session, run, queued: false, created };
  }
  plan(
    p: Principal,
    sessionId: string,
    message: string,
    recordMessage = true,
    images?: ChatImage[],
  ) {
    this.owner(p);
    const s = this.session(sessionId);
    if (s.archivedAt || s.deletedAt)
      throw new DomainError(
        409,
        "Ese chat está archivado o en la papelera y no puede iniciar un ciclo.",
      );
    this.idle(s);
    return this.startPlanningCycle(s, message, recordMessage, images);
  }
  startPlanningCycle(
    s: Session,
    message: string,
    recordMessage = true,
    images?: ChatImage[],
  ) {
    const returnPhase = s.phase;
    if (recordMessage)
      s.messages.push({
        id: id(),
        role: "user",
        content: message,
        createdAt: now(),
        ...(images?.length ? { images: validateChatImages(images) } : {}),
      });
    this.touch(s);
    s.phase = "planning";
    // v1: el planificador NO ve los píxeles; solo una referencia textual a los adjuntos.
    const context = s.messages
      .slice(-20)
      .map((m) => {
        const note = m.images?.length
          ? ` [adjunta ${m.images.length} imagen(es): ${m.images.map((i) => i.name).join(", ")}]`
          : "";
        return `${m.role}: ${m.content}${note}`;
      })
      .join("\n\n");
    const run = this.queue(
      s,
      "planning",
      `${context}\n\nIdeas y ramas guardadas:\n${JSON.stringify(s.nodes.filter((n) => n.kind === "idea"))}\n\nPropuesta previa:\n${JSON.stringify(currentVersion(s)?.proposal ?? null)}`,
      undefined,
      ["superpowers:brainstorming", "superpowers:writing-plans"],
    );
    run.returnPhase = returnPhase;
    return run;
  }
  drainQueued(s: Session) {
    if (this.hasActiveRuns(s)) return;
    if (!["idea", "completed", "paused"].includes(s.phase)) return;
    const queued = s.messages.filter((m) => m.queued);
    if (!queued.length) return;
    const last = queued.at(-1)!;
    for (const m of queued) delete m.queued;
    this.touch(s);
    this.event(
      "session.queue_drained",
      "Los mensajes en cola inician un nuevo ciclo de planeación",
      s.id,
    );
    this.startPlanningCycle(s, last.content, false);
  }
  propose(p: Principal, sessionId: string, input: unknown) {
    if (!["owner", "mcp", "connector"].includes(p.role))
      throw new DomainError(403, "Acceso denegado.");
    const s = this.session(sessionId);
    this.idle(s);
    const proposal = proposalInput.parse(input);
    assertDag(proposal);
    s.versions.push({
      version: s.versions.length + 1,
      digest: digest(proposal),
      proposal,
      createdAt: now(),
    });
    s.phase = "approach";
    s.tasks = proposal.tasks.map((t) => ({ ...t, status: "pending" }));
    const root = s.nodes.find((n) => n.kind === "idea")!;
    const ideas = s.nodes.filter((n) => n.kind === "idea");
    const ideaIds = new Set(ideas.map((n) => n.id));
    for (const idea of ideas) {
      if (idea.parentId && !ideaIds.has(idea.parentId)) idea.parentId = root.id;
    }
    s.nodes = [
      ...ideas,
      ...proposal.alternatives.map((a) => ({
        id: id(),
        parentId: root.id,
        kind: "alternative" as const,
        title: a.title,
        content: `${a.explanation}\n\n${a.tradeoffs}`,
      })),
    ];
    const critique = {
      id: id(),
      parentId: root.id,
      kind: "critique" as const,
      title: "Crítica del enfoque",
      content: proposal.critique,
    };
    s.nodes.push(critique);
    const prompt = {
      id: id(),
      parentId: critique.id,
      kind: "prompt" as const,
      title: `Prompt · versión ${s.versions.length}`,
      content: proposal.prompt,
    };
    s.nodes.push(prompt);
    const taskNodes = new Map(s.tasks.map((t) => [t.id, id()]));
    s.tasks.forEach((t) =>
      s.nodes.push({
        id: taskNodes.get(t.id)!,
        taskId: t.id,
        parentId: t.dependsOn[0] ? taskNodes.get(t.dependsOn[0]) : prompt.id,
        kind: "task",
        title: t.title,
        content: t.prompt,
      }),
    );
    s.messages.push({
      id: id(),
      role: "assistant",
      content: proposal.recommendation,
      createdAt: now(),
    });
    this.touch(s);
    this.event(
      "proposal.created",
      `Propuesta v${s.versions.length}; requiere nuevas aprobaciones`,
      s.id,
    );
    return currentVersion(s)!;
  }
  decide(
    p: Principal,
    sessionId: string,
    milestone: "approach" | "execution",
    version: number,
    fingerprint: string,
    decision: "approved" | "rejected" | "changes",
    explanation: string,
  ) {
    this.owner(p);
    const s = this.session(sessionId),
      v = currentVersion(s);
    if (!v || v.version !== version || v.digest !== fingerprint)
      throw new DomainError(409, "La propuesta cambió. Revisa la versión actual.");
    this.idle(s);
    if (
      s.approvals.some(
        (a) =>
          a.version === version &&
          a.digest === fingerprint &&
          a.milestone === milestone &&
          a.decision === "approved",
      )
    )
      throw new DomainError(409, "Este hito ya está aprobado.");
    if (milestone === "execution" && !this.approved(s, "approach"))
      throw new DomainError(409, "Aprueba primero el enfoque.");
    s.approvals.push({
      id: id(),
      milestone,
      version,
      digest: fingerprint,
      decision,
      explanation,
      createdAt: now(),
    });
    s.phase =
      decision !== "approved"
        ? "paused"
        : milestone === "approach"
          ? "plan"
          : "executing";
    this.touch(s);
    this.event(
      "approval." + decision,
      `${milestone === "approach" ? "Enfoque" : "Ejecución"}: ${decision}. ${explanation}`,
      s.id,
    );
    if (milestone === "execution" && decision === "approved") this.schedule(s);
  }
  approved(s: Session, milestone: "approach" | "execution") {
    const v = currentVersion(s);
    return (
      !!v &&
      s.approvals.some(
        (a) =>
          a.milestone === milestone &&
          a.version === v.version &&
          a.digest === v.digest &&
          a.decision === "approved",
      )
    );
  }
  schedule(s: Session) {
    if (
      !this.approved(s, "execution") ||
      s.phase === "cancelled" ||
      s.phase === "paused"
    )
      return;
    const active = this.state.runs.filter(
      (r) => r.sessionId === s.id && activeStatuses.includes(r.status),
    );
    if (
      active.some(
        (r) =>
          r.status === "uncertain" &&
          (r.kind === "task" || !orphanedRunReason(this.state, r)),
      )
    ) {
      s.phase = "paused";
      return;
    }
    let slots = Math.max(
      0,
      3 -
        this.state.runs.filter(
          (r) => r.kind === "task" && activeStatuses.includes(r.status),
        ).length,
    );
    for (const t of s.tasks) {
      if (slots === 0) break;
      if (
        t.status === "pending" &&
        !t.runId &&
        t.dependsOn.every(
          (d) => s.tasks.find((x) => x.id === d)?.status === "completed",
        )
      ) {
        const v = currentVersion(s)!;
        const r = this.queue(
          s,
          "task",
          `${v.proposal.prompt}\n\nTAREA ASIGNADA: ${t.title}\n${t.prompt}\n\nCriterios:\n${t.acceptance.join("\n")}\n\nÁreas autorizadas:\n${t.areas.join("\n")}`,
          t.id,
          t.skills,
        );
        t.runId = r.id;
        slots--;
      }
    }
    if (
      s.tasks.length &&
      s.tasks.every((t) => t.status === "completed") &&
      !this.state.runs.some(
        (r) =>
          r.sessionId === s.id &&
          r.kind === "review" &&
          !["failed", "cancelled"].includes(r.status) &&
          r.approvedVersion === currentVersion(s)?.version,
      )
    ) {
      s.phase = "review";
      this.queue(
        s,
        "review",
        `Revisa de forma independiente el cumplimiento del plan. No modifiques archivos. Incluye hallazgos, pruebas verificadas, limitaciones y un veredicto.\n${JSON.stringify(currentVersion(s)!.proposal)}\nResultados:\n${JSON.stringify(this.state.runs.filter((r) => r.sessionId === s.id && r.kind === "task" && r.approvedVersion === currentVersion(s)?.version).map((r) => ({ output: r.output, branch: r.branch, changes: r.changes })))}`,
      );
    }
  }
  claim(p: Principal) {
    if (p.role !== "connector") throw new DomainError(403, "Se requiere un conector.");
    const c = this.state.connectors.find((c) => c.id === p.id);
    if (!c) throw new DomainError(409, "Registra el conector primero.");
    if (Date.now() - Date.parse(c.lastSeen) >= 30000) c.lastSeen = now();
    const run = this.state.runs.find(
      (r) =>
        r.status === "queued" &&
        this.session(r.sessionId).phase ===
          (r.kind === "planning"
            ? "planning"
            : r.kind === "review"
              ? "review"
              : "executing") &&
        this.state.projects.some(
          (x) => x.id === r.projectId && x.connectorId === p.id,
        ) &&
        (r.kind === "planning"
          ? (c.planning ?? c.opencode)
          : r.kind === "review"
            ? c.opencode
            : c.opencode || c.codex),
    );
    if (!run) return null;
    if (run.kind !== "planning") {
      const s = this.session(run.sessionId);
      if (
        !this.approved(s, "execution") ||
        currentVersion(s)?.digest !== run.approvedDigest ||
        currentVersion(s)?.version !== run.approvedVersion
      )
        throw new DomainError(409, "La ejecución perdió su aprobación.");
    }
    run.status = "running";
    run.connectorId = p.id;
    run.startedAt = now();
    const s = this.session(run.sessionId);
    const task = s.tasks.find((t) => t.id === run.taskId);
    if (task) task.status = "running";
    this.event("run.started", "El conector inició la ejecución", s.id, run.id);
    return run;
  }
  finish(
    p: Principal,
    runId: string,
    result: {
      status: "completed" | "failed" | "cancelled" | "uncertain";
      output?: string;
      error?: string;
      proposal?: unknown;
      reply?: string;
      externalSessionId?: string;
      worktree?: string;
      branch?: string;
      baseCommit?: string;
      changes?: string;
      preflightFailure?: boolean;
    },
  ) {
    const r = this.run(runId);
    this.assigned(p, r);
    if (terminalStatuses.includes(r.status)) return;
    const s = this.session(r.sessionId);
    const recoveredTask = r.kind === "task" && r.status === "uncertain";
    r.status = result.status;
    r.output = result.output ?? r.output;
    r.error = result.error;
    r.preflightFailure = result.preflightFailure === true;
    r.finishedAt = now();
    for (const key of [
      "externalSessionId",
      "worktree",
      "branch",
      "baseCommit",
      "changes",
    ] as const)
      if (result[key]) r[key] = result[key];
    this.state.permissions
      .filter((x) => x.runId === r.id && !x.decision)
      .forEach((x) => (x.decision = "decline"));
    const task = s.tasks.find((t) => t.id === r.taskId);
    if (task) task.status = r.status === "completed" ? "completed" : "failed";
    this.touch(s);
    this.event("run." + r.status, result.error ?? "Ejecución " + r.status, s.id, r.id);
    if (s.phase === "cancelled") return;
    if (r.status !== "completed") {
      s.phase = "paused";
      this.cancelQueued(s);
      this.drainQueued(s);
      return;
    }
    if (r.kind === "planning") {
      if (!result.proposal && result.reply) {
        s.messages.push({
          id: id(),
          role: "assistant",
          content: result.reply,
          model: r.model,
          createdAt: now(),
        });
        s.phase = r.returnPhase ?? (currentVersion(s) ? "approach" : "idea");
        this.event(
          "planner.replied",
          "El planificador respondió en el chat",
          s.id,
          r.id,
        );
        this.drainQueued(s);
        return;
      }
      if (!result.proposal) {
        r.status = "failed";
        r.error = "El planificador no devolvió una propuesta válida.";
        s.phase = "paused";
        this.drainQueued(s);
        return;
      }
      this.propose(p, s.id, result.proposal);
      const response = s.messages.at(-1);
      if (response?.role === "assistant") response.model = r.model;
    } else if (r.kind === "review") {
      s.phase = "completed";
      s.nodes.push({
        id: id(),
        parentId: s.nodes.filter((n) => n.kind === "task").at(-1)?.id,
        kind: "review",
        title: "Revisión final",
        content: r.output,
      });
    } else {
      if (
        recoveredTask &&
        s.phase === "paused" &&
        this.approved(s, "execution") &&
        currentVersion(s)?.digest === r.approvedDigest &&
        currentVersion(s)?.version === r.approvedVersion &&
        !s.tasks.some((t) => t.status === "failed") &&
        !this.state.runs.some(
          (other) => other.sessionId === s.id && other.status === "uncertain",
        )
      ) {
        s.phase = "executing";
        this.event(
          "session.reconciled",
          "Resultado confirmado. Continúa el plan aprobado.",
          s.id,
          r.id,
        );
      }
      this.schedule(s);
    }
    this.drainQueued(s);
    for (const other of this.state.sessions.filter(
      (x) => x.id !== s.id && x.phase === "executing",
    ))
      this.schedule(other);
  }
  retryPreflight(p: Principal, runId: string) {
    this.owner(p);
    const previous = this.run(runId),
      s = this.session(previous.sessionId),
      version = currentVersion(s);
    this.idle(s);
    if (!canRetryPreflight(previous) || s.phase !== "paused")
      throw new DomainError(
        409,
        "Solo se puede reintentar una tarea que falló antes de iniciar su ejecución. Reconcilia primero cualquier resultado incierto.",
      );
    if (
      !this.approved(s, "execution") ||
      !this.approved(s, "approach") ||
      version?.digest !== previous.approvedDigest ||
      version?.version !== previous.approvedVersion
    )
      throw new DomainError(
        409,
        "El plan cambió o perdió su aprobación. Revisa y aprueba la versión vigente.",
      );
    const task = s.tasks.find(
      (t) => t.id === previous.taskId && t.runId === previous.id,
    );
    if (!task || task.status !== "failed")
      throw new DomainError(409, "La tarea ya no corresponde a esta ejecución.");
    task.status = "pending";
    task.runId = undefined;
    s.phase = "executing";
    this.event(
      "run.retry_requested",
      "El propietario reintentó la preparación de una tarea que no llegó a ejecutarse.",
      s.id,
      previous.id,
    );
    this.schedule(s);
    return task.runId ? this.run(task.runId) : null;
  }
  cancelQueued(s: Session) {
    this.state.runs
      .filter((r) => r.sessionId === s.id && r.status === "queued")
      .forEach((r) => {
        r.status = "cancelled";
        const task = s.tasks.find((t) => t.runId === r.id);
        if (task) {
          task.runId = undefined;
          task.status = "pending";
        }
      });
  }
  cancel(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    this.resolveOrphans(s);
    s.phase = "cancelled";
    this.touch(s);
    this.cancelQueued(s);
    this.event(
      "session.cancelled",
      "Cancelación solicitada; los procesos activos deben confirmar su detención.",
      s.id,
    );
  }
  /**
   * Cierra runs huérfanos de la sesión:
   * - queued nunca reclamado -> cancelled (sin efectos secundarios) y tarea a pending.
   * - running/waiting_permission -> uncertain con motivo/evento (evidencia conservada).
   * - uncertain -> se conserva intacto para reconciliación del propietario.
   */
  resolveOrphans(s: Session) {
    const at = Date.now();
    let resolved = 0;
    for (const r of this.state.runs) {
      if (r.sessionId !== s.id || !activeStatuses.includes(r.status)) continue;
      const reason = orphanedRunReason(this.state, r, at);
      if (!reason) continue;
      resolved++;
      if (r.status !== "uncertain") this.markOrphan(r, reason, at);
    }
    return resolved;
  }
  private markOrphan(r: AgentRun, reason: string, at: number) {
    const stamp = new Date(at).toISOString();
    const s = this.state.sessions.find((x) => x.id === r.sessionId);
    if (r.status === "queued") {
      r.status = "cancelled";
      r.error = reason;
      r.finishedAt = stamp;
      if (!s) return;
      const task = s.tasks.find((t) => t.runId === r.id);
      if (task) {
        task.runId = undefined;
        task.status = "pending";
      }
      if (!["cancelled", "completed"].includes(s.phase)) s.phase = "paused";
      this.touch(s);
      this.event(
        "run.orphaned",
        `Ejecución huérfana cancelada: ${reason}`,
        s.id,
        r.id,
      );
      return;
    }
    if (r.status === "running" || r.status === "waiting_permission") {
      r.status = "uncertain";
      r.error = reason;
      r.finishedAt ??= stamp;
      this.state.permissions
        .filter((x) => x.runId === r.id && !x.decision)
        .forEach((x) => (x.decision = "decline"));
      if (s) {
        const task = s.tasks.find((t) => t.id === r.taskId && t.runId === r.id);
        if (task) task.status = "failed";
        if (s.phase !== "cancelled") {
          s.phase = "paused";
          this.touch(s);
        }
        this.event(
          "run.uncertain",
          "Conector desconectado; no se repetirá la ejecución automáticamente.",
          s.id,
          r.id,
        );
      }
    }
  }
  /** Acción «Cancelar y continuar»: cierra huérfanos y drena mensajes en cola. */
  recoverSession(p: Principal, sessionId: string) {
    this.owner(p);
    const s = this.session(sessionId);
    if (s.archivedAt || s.deletedAt)
      throw new DomainError(409, "Ese chat está archivado o en la papelera.");
    if (s.phase === "cancelled")
      throw new DomainError(
        409,
        "El chat está cancelado; envía un mensaje nuevo para continuar.",
      );
    const resolved = this.resolveOrphans(s);
    let discarded = 0;
    for (const r of this.state.runs) {
      if (r.sessionId !== s.id || r.status !== "uncertain") continue;
      if (r.kind !== "planning") continue;
      if (!orphanedRunReason(this.state, r)) continue;
      r.status = "failed";
      r.error ??= "Planeación huérfana descartada por el propietario.";
      r.finishedAt ??= new Date().toISOString();
      this.event(
        "run.reconciled",
        "Planeación huérfana descartada por el propietario.",
        s.id,
        r.id,
      );
      discarded++;
    }
    if (s.phase === "planning" && !this.hasActiveRuns(s)) s.phase = "paused";
    const before = this.state.runs.length;
    this.drainQueued(s);
    const run = this.state.runs.length > before ? this.state.runs.at(-1)! : null;
    if (resolved || discarded || run)
      this.event(
        "session.orphans_recovered",
        resolved || discarded
          ? "Ejecuciones huérfanas cerradas; el chat queda listo para continuar."
          : "Mensajes en cola movidos a un ciclo nuevo.",
        s.id,
      );
    return { resolved: resolved + discarded, run };
  }
  recoverStale() {
    const at = Date.now();
    for (const r of this.state.runs) {
      if (!activeStatuses.includes(r.status)) continue;
      const reason = orphanedRunReason(this.state, r, at);
      if (!reason) continue;
      if (r.status === "uncertain") {
        // Nunca se altera la evidencia de una reconciliación pendiente; solo
        // se evita que la sesión siga anunciando "Planeando" si quedó huérfana.
        const s = this.state.sessions.find((x) => x.id === r.sessionId);
        if (s && s.phase === "planning") {
          s.phase = "paused";
          this.touch(s);
        }
        continue;
      }
      this.markOrphan(r, reason, at);
    }
  }
  /**
   * Purga de mantenimiento: borra todos los chats y su estado dependiente,
   * conservando proyectos, conectores, credenciales, motores y publicaciones
   * globales (repository/bootstrap). Solo owner (o credencial de mantenimiento
   * que el Worker traduce a owner).
   */
  resetChats(p: Principal) {
    this.owner(p);
    const removed = {
      sessions: this.state.sessions.length,
      runs: this.state.runs.length,
      permissions: this.state.permissions.length,
      visuals: (this.state.visuals ?? []).length,
      artifacts: this.state.artifacts.length,
      releases: this.state.releases.filter(
        (r) => !["repository", "bootstrap"].includes(r.kind ?? "agents"),
      ).length,
      events: this.state.events.filter((e) => e.sessionId || e.runId).length,
    };
    this.state.sessions = [];
    this.state.runs = [];
    this.state.permissions = [];
    this.state.visuals = [];
    this.state.artifacts = [];
    this.state.events = this.state.events.filter(
      (e) => !e.sessionId && !e.runId,
    );
    this.state.releases = this.state.releases.filter((r) =>
      ["repository", "bootstrap"].includes(r.kind ?? "agents"),
    );
    this.event(
      "workspace.chats_reset",
      `Todos los chats fueron borrados (${removed.sessions} sesiones, ${removed.runs} ejecuciones); se conservaron proyectos, conectores, credenciales y ajustes.`,
    );
    return {
      removed,
      kept: {
        projects: this.state.projects.length,
        connectors: this.state.connectors.length,
        credentials: this.state.credentials.length,
        engines: !!this.state.engines,
        globalReleases: this.state.releases.length,
      },
    };
  }
}
