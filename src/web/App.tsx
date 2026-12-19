import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  GitBranch,
  Layers,
  Link2,
  Menu,
  MessageSquare,
  Network,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Shapes,
  ShieldCheck,
  Square,
  Workflow,
  X,
} from "lucide-react";
import {
  currentVersion,
  isSessionActive,
  type ChatImage,
  sessionActivityAt,
  type Proposal,
  type Session,
  type Workspace,
} from "../shared/model";
import type { ChatAction } from "./ChatHistory";
import { Sidenav } from "./Sidenav";
import { request, useWorkspace } from "./api";
import { readLocal, writeLocal, useLocalText } from "./persistence";
import { Releases } from "./Releases";
import { BrowserNotifications } from "./BrowserNotifications";
import { PreviewIdentity } from "./PreviewIdentity";
import { Appearance } from "./Appearance";
import { Flow, WorkflowGuide } from "./Flow";
import { Empty } from "./Empty";
import { RunCard } from "./RunCard";
import { PermissionCard } from "./PermissionCard";
import { EngineSelector } from "./EngineSelector";
import { UsagePanel } from "./UsagePanel";
import { waitingItems, type WaitingItem } from "../shared/notifications";
import { connectorIsLive, orphanedRunReason, runConnectorId } from "../shared/run-state";
import { phaseLabels, relativeTime, stamp } from "./format";
import { ActivityLogCard } from "./ActivityCard";
import {
  CloseIcon,
  CopyIcon,
  DoneIcon,
  SpeakerIcon,
  WarningIcon,
} from "./icons";
import { AgentMark } from "./AgentMark";
import { Composer } from "./Composer";
import { summarizeRunsBetween } from "./activityLog";
import { Button } from "./Button";

export { Empty };
import skillLock from "../../skills-lock.json";

type Page =
  "workshop" | "execution" | "console" | "skills" | "connections" | "releases";
const MarkdownMessage = lazy(() => import("./MarkdownMessage"));
const VisualPanel = lazy(() =>
  import("./VisualPanel").then((m) => ({ default: m.VisualPanel })),
);
const phases = phaseLabels;
export const sessionsForProject = (sessions: Session[], projectFilter: string) =>
  !projectFilter ? sessions : sessions.filter((s) => s.projectId === projectFilter);
export const deriveCurrentSession = (sessions: Session[], sessionId?: string) =>
  sessions.find((s) => s.id === sessionId && isSessionActive(s)) ??
  sessions
    .filter(isSessionActive)
    .sort(
      (a, b) =>
        Date.parse(sessionActivityAt(b)) - Date.parse(sessionActivityAt(a)),
    )
    .at(0);
function Mark() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path
        d="M4 26V6h24v20H12V14h8v5M8 26V10h16v12H16v-4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
    </svg>
  );
}
export function App() {
  const closeModal = useCallback(() => setModal(null), []);
  const { state, error, refresh, updateAvailable, deployedBuildId } = useWorkspace();
  const [page, setPage] = useState<Page>(() =>
      location.hash === "#releases" ? "releases" : "workshop",
    ),
    [sessionId, setSessionId] = useState<string | undefined>(() =>
      /^#chat\/[a-zA-Z0-9-]{1,100}$/.test(location.hash)
        ? location.hash.slice(6)
        : readLocal("selected-session", undefined),
    ),
    [projectFilter, setProjectFilter] = useState(""),
    [newChat, setNewChat] = useState(
      () =>
        !location.hash.startsWith("#chat/") &&
        readLocal<string>("selected-session", "") === "__new__",
    ),
    [selected, setSelected] = useState<string>();
  const [modal, setModal] = useState<"create" | "branch" | "edit" | null>(null),
    [copiedId, setCopiedId] = useState<string>();
  const [speakingId, setSpeakingId] = useState<string>();
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [mobileNav, setMobileNav] = useState(false),
    [showWaiting, setShowWaiting] = useState(false),
    [supportPanel, setSupportPanel] = useState<
      "proposal" | "flow" | "visual" | "activity" | null
    >(null);
  const projectSessions = sessionsForProject(state?.sessions ?? [], projectFilter);
  const session = newChat
      ? undefined
      : deriveCurrentSession(projectSessions, sessionId),
    version = session && currentVersion(session);
  const [draft, setDraft] = useState(""),
    [reason, setReason] = useState("");
  const [chatImages, setChatImages] = useState<ChatImage[]>([]);
  const [viewerImage, setViewerImage] = useState<ChatImage | null>(null);
  const viewerRef = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = viewerRef.current;
    if (!dialog) return;
    if (viewerImage && !dialog.open) dialog.showModal();
    if (!viewerImage && dialog.open) dialog.close();
  }, [viewerImage]);
  const chatInput = useRef<HTMLTextAreaElement>(null),
    chatBody = useRef<HTMLDivElement>(null),
    menuButton = useRef<HTMLButtonElement>(null);
  const previousVersion = useRef<{ sessionId: string; digest: string } | null>(null);
  const previousVisual = useRef<string | null>(null);
  const [chatProjectId, setChatProjectId] = useState("");
  const targetProject =
    session?.projectId ||
    chatProjectId ||
    projectFilter ||
    state?.projects[0]?.id ||
    "";
  const [message, setMessage] = useLocalText(
    `draft:${targetProject}:${session?.id ?? "new"}`,
  );
  useEffect(() => {
    writeLocal("selected-session", sessionId);
  }, [sessionId]);
  useEffect(() => {
    if (chatBody.current) chatBody.current.scrollTop = chatBody.current.scrollHeight;
  }, [session?.messages.length, session?.phase]);
  useEffect(() => {
    setSelected(undefined);
    setReason("");
    setChatImages([]);
  }, [session?.id]);
  useEffect(() => {
    setDraft(version?.proposal.prompt ?? "");
    if (
      version &&
      session &&
      previousVersion.current?.sessionId === session.id &&
      previousVersion.current.digest !== version.digest
    )
      setSupportPanel("proposal");
    previousVersion.current =
      version && session ? { sessionId: session.id, digest: version.digest } : null;
  }, [version?.digest, session?.id]);
  useEffect(() => {
    const latest =
      session && state
        ? [...(state.visuals ?? [])]
            .filter((v) => v.sessionId === session.id)
            .at(-1)
        : undefined;
    const signature = latest
      ? `${session!.id}:${latest.id}:${latest.revision}`
      : null;
    if (signature && previousVisual.current && previousVisual.current !== signature)
      setSupportPanel("visual");
    if (signature || previousVisual.current?.startsWith(`${session?.id}:`))
      previousVisual.current = signature;
  }, [state?.visuals, session?.id]);
  useEffect(() => {
    if (!supportPanel) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !modal) {
        setSupportPanel(null);
        chatInput.current?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [supportPanel, modal]);
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setNotice("");
    try {
      const result = await request<unknown>(path, body);
      await refresh();
      return result;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "No se pudo completar la operación.");
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const safe = (fn: () => Promise<unknown>) => {
    void fn().catch(() => {});
  };
  const nav = (p: Page) => {
    setPage(p);
    setMobileNav(false);
  };
  const waiting = state ? waitingItems(state) : [];
  const openWaiting = (item: WaitingItem) => {
    if (item.sessionId && state?.sessions.some((s) => s.id === item.sessionId)) {
      setSessionId(item.sessionId);
      setNewChat(false);
    }
    setPage(item.target.view);
    setSupportPanel(item.target.supportPanel ?? null);
    setShowWaiting(false);
    setMobileNav(false);
  };
  const runs = state?.runs.filter((r) => r.sessionId === session?.id) ?? [];
  const sessionReleases =
    state?.releases.filter((r) => r.sessionId === session?.id) ?? [];
  const planningConnector = state?.connectors.find(
    (c) => c.id === state.projects.find((p) => p.id === targetProject)?.connectorId,
  );
  const plannerLabel = planningConnector?.planningModel ?? "Planificador de Daedalus";
  // Catálogo del picker: primer conector con models (mismo criterio que el servidor).
  const catalogConnector = state?.connectors.find((c) => c.models?.length);
  const catalogSelection =
    state?.engines?.opencode ??
    (catalogConnector?.model
      ? {
          model: catalogConnector.model,
          variant: catalogConnector.modelVariant,
          updatedAt: catalogConnector.lastSeen,
        }
      : undefined);
  const activeRuns = runs.filter((r) =>
    ["queued", "running", "waiting_permission", "uncertain"].includes(r.status),
  );
  const orphanRun = state
    ? activeRuns.find((r) => orphanedRunReason(state, r))
    : undefined;
  const orphanReason =
    state && orphanRun ? orphanedRunReason(state, orphanRun) : undefined;
  const blockingRuns = state
    ? activeRuns.filter((r) => !orphanedRunReason(state, r))
    : [];
  const hasActive = activeRuns.length > 0;
  const hasBlocking = blockingRuns.length > 0;
  const orphanBanner = !!orphanRun && !hasBlocking && (
    !session ||
    session.phase === "paused" ||
    session.phase === "planning" ||
    orphanRun.status !== "uncertain"
  );
  const progressRun =
    blockingRuns.find((r) => r.status === "waiting_permission") ??
    blockingRuns.find((r) => ["queued", "running"].includes(r.status)) ??
    blockingRuns.find((r) => r.status === "uncertain");
  const progressConnectorOnline =
    state && progressRun
      ? connectorIsLive(state, runConnectorId(state, progressRun))
      : true;
  const progressLabel = progressRun
    ? progressRun.status === "uncertain"
      ? "Esperando tu revisión"
      : !progressConnectorOnline
        ? "Sin conexión con tu equipo · esperando conector"
        : progressRun.status === "waiting_permission"
          ? "Esperando tu permiso"
          : progressRun.kind === "planning"
            ? "Planeando"
            : progressRun.kind === "review"
              ? "Revisando"
              : "Ejecutando"
    : "Ejecutando";
  const progressStart = progressRun?.startedAt ?? progressRun?.createdAt;
  const progressElapsed =
    progressRun &&
    progressRun.status !== "uncertain" &&
    progressConnectorOnline &&
    progressStart
      ? Math.max(0, Math.round((Date.now() - Date.parse(progressStart)) / 1000))
      : null;
  const selectedNode = session?.nodes.find((n) => n.id === selected);
  const pending = state?.permissions.filter((p) => !p.decision) ?? [];
  const anyOnline = state?.connectors.some(
    (c) => Date.now() - Date.parse(c.lastSeen) < 45000,
  );
  const executionApproved = session?.approvals.some(
    (a) =>
      a.milestone === "execution" &&
      a.version === version?.version &&
      a.digest === version?.digest &&
      a.decision === "approved",
  );
  const canResume =
    session?.phase === "paused" &&
    executionApproved &&
    !hasBlocking &&
    !session.tasks.some((t) => t.status === "failed");
  function resumePlan() {
    if (!session || !canResume) return;
    safe(() => act("/sessions/" + session.id + "/resume", {}));
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if ((!message.trim() && chatImages.length === 0) || busy || !targetProject) return;
    const reply = (await act("/chat", {
      sessionId: newChat ? undefined : session?.id,
      projectId: targetProject,
      message: message.trim(),
      newSession: newChat || undefined,
      ...(chatImages.length ? { images: chatImages } : {}),
    })) as { sessionId: string; queued?: boolean };
    setSessionId(reply.sessionId);
    setNewChat(false);
    setMessage("");
    setChatImages([]);
    if (reply.queued)
      setNotice(
        "Mensaje añadido a este chat. Se aplicará en el siguiente ciclo, cuando termine el trabajo en curso.",
      );
    else setSupportPanel(null);
  }
  function focusChatSearch() {
    setMobileNav(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById("chat-history");
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("chat-search")?.focus({ preventScroll: true });
      }),
    );
  }
  useEffect(() => {
    const cmdK = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        focusChatSearch();
      }
    };
    window.addEventListener("keydown", cmdK);
    return () => window.removeEventListener("keydown", cmdK);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Drawer móvil: Esc cierra la sidenav y devuelve el foco al botón Menú.
  useEffect(() => {
    if (!mobileNav) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileNav(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [mobileNav]);
  // Detener la lectura al cambiar de sesión y al desmontar.
  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window)
      window.speechSynthesis.cancel();
    setSpeakingId(undefined);
    setCopiedId(undefined);
  }, [session?.id]);
  useEffect(
    () => () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window)
        window.speechSynthesis.cancel();
    },
    [],
  );
  async function copyMessage(m: { id: string; content: string }) {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopiedId(m.id);
      setTimeout(
        () => setCopiedId((c) => (c === m.id ? undefined : c)),
        1500,
      );
    } catch {
      setNotice("No se pudo copiar el mensaje.");
    }
  }
  function toggleSpeak(m: { id: string; content: string }) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speakingId === m.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(undefined);
      return;
    }
    window.speechSynthesis.cancel();
    const done = () =>
      setSpeakingId((c) => (c === m.id ? undefined : c));
    const u = new SpeechSynthesisUtterance(m.content);
    u.lang = "es-ES";
    u.onend = done;
    u.onerror = done;
    setSpeakingId(m.id);
    window.speechSynthesis.speak(u);
  }
  function startChat() {
    setSessionId("__new__");
    setNewChat(true);
    setSupportPanel(null);
    setMessage("");
    setSelected(undefined);
    setPage("workshop");
    setMobileNav(false);
    requestAnimationFrame(() => chatInput.current?.focus());
  }
  const chatAction = (action: ChatAction, target: Session, title?: string) => {
    safe(async () => {
      if (action === "rename") {
        if (!title) return;
        await act("/sessions/" + target.id + "/rename", { title });
        return;
      }
      await act("/sessions/" + target.id + "/" + action, {});
      if (
        (action === "archive" || action === "trash") &&
        session?.id === target.id
      )
        setSessionId(undefined);
    });
  };
  async function decide(decision: "approved" | "rejected" | "changes") {
    if (!session || !version) return;
    const milestone = session.approvals.some(
      (a) =>
        a.milestone === "approach" &&
        a.version === version.version &&
        a.digest === version.digest &&
        a.decision === "approved",
    )
      ? "execution"
      : "approach";
    await act("/sessions/" + session.id + "/decision", {
      milestone,
      version: version.version,
      digest: version.digest,
      decision,
      explanation: reason,
    });
    setReason("");
    if (milestone === "execution" && decision === "approved")
      setSupportPanel("activity");
  }
  return (
    <div
      className={
        "app-shell " +
        (page === "workshop" ? "chat-app " : "") +
        (mobileNav ? "nav-open" : "")
      }
    >
      <Sidenav
        page={page}
        supportPanel={supportPanel}
        showWaiting={showWaiting}
        waitingCount={waiting.length}
        pendingCount={pending.length}
        projects={state?.projects ?? []}
        projectFilter={projectFilter}
        onProjectFilterChange={(id) => {
          setProjectFilter(id);
          setChatProjectId("");
          setSessionId(undefined);
          setSelected(undefined);
        }}
        onNav={nav}
        onOpenSupport={(panel) => {
          nav("workshop");
          setSupportPanel(panel);
        }}
        onToggleWaiting={() => setShowWaiting(!showWaiting)}
        anyOnline={anyOnline}
        sessions={projectSessions}
        currentId={session?.id}
        projectNames={Object.fromEntries(
          (state?.projects ?? []).map((p) => [p.id, p.name]),
        )}
        onOpenChat={(s) => {
          setSessionId(s.id);
          setNewChat(false);
          setMobileNav(false);
          nav("workshop");
        }}
        onNewChat={startChat}
        onChatAction={chatAction}
        onShowAllProjects={
          projectFilter ? () => setProjectFilter("") : undefined
        }
      />
      <div className="main-shell">
        <header className="topbar">
          <button
            ref={menuButton}
            className="icon-button mobile-menu"
            aria-label="Abrir navegación"
            aria-expanded={mobileNav}
            onClick={() => setMobileNav(!mobileNav)}
          >
            <Menu size={20} />
            <span>Menú</span>
          </button>
          <div className="breadcrumb">
            <span>Mi taller</span>
            <ChevronRight size={13} />
            <span>
              {state?.projects.find(
                (p) => p.id === (session?.projectId || projectFilter),
              )?.name ?? "De la idea a la ejecución"}
            </span>
          </div>
          <div className="topbar-right">
            <button
              className="usage-indicator"
              onClick={() => nav("connections")}
              aria-label="Consultar uso de OpenCode Go"
              title="Uso de OpenCode Go y selección de modelo"
            >
              Go ·{" "}
              {planningConnector?.usage?.windows
                ? `${Math.min(...Object.values(planningConnector.usage.windows).map((w) => w.remainingPercent)).toFixed(0)}%`
                : "—"}
              {planningConnector?.usage &&
                (!planningConnector.usage.connected ||
                  Date.now() - Date.parse(planningConnector.usage.lastAttemptAt) >
                    120000) &&
                " ◌"}
            </button>
            <Appearance>
              <BrowserNotifications
                state={state}
                openSession={(id) => {
                  if (!state?.sessions.some((s) => s.id === id)) return;
                  setSessionId(id);
                  setNewChat(false);
                  setPage("workshop");
                  setSupportPanel("activity");
                }}
              />
            </Appearance>
            <ShieldCheck size={15} />
            <span>Aprobación humana</span>
            <button
              className="icon-button"
              aria-label="Actualizar estado"
              title={error ? "Sin conexión con el servidor" : "Estado sincronizado"}
              onClick={() => void refresh()}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </header>
        {showWaiting && (
          <section className="waiting-tray" aria-label={`Te esperan: ${waiting.length} en espera`}>
            <h2>Te esperan</h2>
            {waiting.length ? (
              <ul>
                {waiting.map((item, i) => {
                  const s = item.sessionId ? state?.sessions.find((x) => x.id === item.sessionId) : undefined;
                  const proj = s ? state?.projects.find((p) => p.id === s.projectId) : undefined;
                  return (
                    <li key={`${item.kind}:${item.sessionId ?? ""}:${item.runId ?? item.releaseId ?? ""}:${i}`}>
                      <button type="button" onClick={() => openWaiting(item)}>
                        <strong>{item.title}</strong>
                        <span>{relativeTime(item.at)}{s ? ` · ${s.title}` : ""}{proj ? ` · ${proj.name}` : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>Nada en espera</p>
            )}
          </section>
        )}
        <main className={"sheet " + (page === "workshop" ? "chat-sheet" : "")}>
          <PreviewIdentity deployedBuildId={deployedBuildId} />
          {updateAvailable && (
            <div className="notice" role="status">
              Hay una nueva versión de Daedalus. Tu borrador está guardado.
              <button onClick={() => location.reload()}>Actualizar ahora</button>
            </div>
          )}
          {(error || notice) && (
            <div className="notice" role="alert">
              {notice || error}
              <button
                className="icon-button"
                aria-label="Cerrar aviso"
                onClick={() => setNotice("")}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {!state ? (
            <div className="loading-state">
              <Mark />
              <h1>Abriendo el taller</h1>
              <p>{error || "Conectando con Daedalus…"}</p>
              <div className="skeletons" aria-hidden="true">
                <div className="skeleton-bubble right" />
                <div className="skeleton-bubble left" />
                <div className="skeleton-work" />
              </div>
              <button onClick={() => void refresh()}>Reintentar</button>
            </div>
          ) : (
            <>
              {page !== "workshop" && (
                <div className="page-heading">
                  <div>
                    <div className="eyebrow">
                      {page === "releases"
                        ? "Publicaciones"
                        : page === "execution"
                          ? "Del plan al resultado"
                          : page === "skills"
                            ? "Conocimiento con procedencia"
                            : page === "console"
                              ? "Registro de actividad"
                              : "Tu estación de trabajo"}
                    </div>
                    <h1>
                      {page === "releases"
                        ? "Publicaciones"
                        : page === "execution"
                          ? "Ejecución"
                          : page === "console"
                            ? "Consola"
                            : page === "skills"
                              ? "Biblioteca de skills"
                              : "Conexiones"}
                    </h1>
                    <p>
                      {page === "execution"
                        ? "Tareas, permisos y evidencia del trabajo aprobado."
                        : page === "skills"
                          ? "Cada especialidad tiene un lugar en el proceso."
                          : page === "console"
                            ? "Lo que ocurrió, en el orden en que ocurrió."
                            : "El panel coordina. Tu equipo conserva las credenciales y ejecuta."}
                    </p>
                  </div>
                  <div className="heading-actions">
                    {session && page === "execution" && (
                      <span className={"phase phase-" + session.phase}>
                        <span className="status-dot" />
                        {phases[session.phase]}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {page === "workshop" && (
                <>
                  <div className="workshop-toolbar">
                    <div className="view-label">
                      <MessageSquare size={15} />
                      <h1 title={session?.title}>{session?.title ?? "Conversación"}</h1>
                      {session && (
                        <span className="subtle">{session.nodes.length} nodos</span>
                      )}
                    </div>
                    <div className="toolbar-actions">
                      <button
                        className="context-toggle"
                        aria-label="Ver propuesta"
                        aria-expanded={supportPanel === "proposal"}
                        onClick={() =>
                          setSupportPanel((s) => (s === "proposal" ? null : "proposal"))
                        }
                      >
                        <FileText size={15} />
                        <span>Propuesta</span>
                        {version && <small>v{version.version}</small>}
                      </button>
                      <button
                        className="context-toggle"
                        aria-label="Ver flujo de ideas"
                        aria-expanded={supportPanel === "flow"}
                        onClick={() =>
                          setSupportPanel((s) => (s === "flow" ? null : "flow"))
                        }
                      >
                        <Network size={15} />
                        <span>Flujo</span>
                      </button>
                      <button
                        className="context-toggle"
                        aria-label="Ver visual"
                        aria-expanded={supportPanel === "visual"}
                        onClick={() =>
                          setSupportPanel((s) => (s === "visual" ? null : "visual"))
                        }
                      >
                        <Shapes size={15} />
                        <span>Visual</span>
                      </button>
                      <button
                        className="context-toggle"
                        aria-label="Ver agentes"
                        aria-expanded={supportPanel === "activity"}
                        onClick={() =>
                          setSupportPanel((s) => (s === "activity" ? null : "activity"))
                        }
                      >
                        <Workflow size={15} />
                        <span>Agentes</span>
                      </button>
                      {session && (
                        <>
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelected(session.nodes[0]?.id);
                              setModal("branch");
                            }}
                          >
                            <GitBranch size={14} />
                            Ramificar
                          </button>
                          {version && (
                            <button
                              className="text-button"
                              onClick={() => setModal("edit")}
                              disabled={hasBlocking}
                            >
                              <FileText size={14} />
                              Editar plan
                            </button>
                          )}
                        </>
                      )}
                      <span className="mono">
                        {version ? "v" + version.version : "Inicio"}
                      </span>
                    </div>
                  </div>
                  <div
                    className={
                      "workshop-layout chat-layout " +
                      (supportPanel ? "with-context" : "")
                    }
                  >
                    <section
                      className="conversation-main"
                      aria-label="Chat con Daedalus"
                    >
                      <div
                        className="conversation-scroll"
                        ref={chatBody}
                        role="log"
                        aria-label="Mensajes de la conversación"
                        aria-live="polite"
                      >
                        <div className="conversation-content">
                          <>
                            {session?.messages.map((m, idx) => {
                              const summary =
                                m.role === "assistant"
                                  ? summarizeRunsBetween(
                                      runs,
                                      idx > 0
                                        ? (session.messages[idx - 1]?.createdAt ?? null)
                                        : null,
                                      m.createdAt,
                                    )
                                  : null;
                              const agentName = m.model ?? "Asistente";
                              return (
                                <Fragment key={m.id}>
                                  {summary && summary.count > 0 && (
                                    <div className="tool-line">
                                      {summary.failed ? (
                                        <span className="tool-line-failed">
                                          <WarningIcon size={14} />
                                        </span>
                                      ) : (
                                        <span className="tool-line-done">
                                          <DoneIcon size={14} />
                                        </span>
                                      )}
                                      Ejecutó {summary.count} paso
                                      {summary.count !== 1 ? "s" : ""}
                                      {summary.durationSeconds != null &&
                                        ` · ${summary.durationSeconds}s`}
                                    </div>
                                  )}
                                  <article className={"message " + m.role}>
                                    {m.role === "assistant" ? (
                                      <div className="msg-head">
                                        <AgentMark
                                          id={m.model ?? `assistant:${session?.id ?? "new"}`}
                                          label={agentName}
                                          size={16}
                                        />
                                        <span>{agentName}</span>
                                        <time className="mono-time">
                                          {stamp(m.createdAt)}
                                        </time>
                                        {m.queued && (
                                          <span className="queued-chip">
                                            En cola para el siguiente ciclo
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <div>
                                        Tú
                                        <time>{stamp(m.createdAt)}</time>
                                        {m.queued && (
                                          <span className="queued-chip">
                                            En cola para el siguiente ciclo
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {m.images && m.images.length > 0 && (
                                      <div className="message-images">
                                        {m.images.map((img) => (
                                          <button
                                            key={img.id}
                                            type="button"
                                            className="message-image-button"
                                            aria-label={`Ver imagen ${img.name}`}
                                            onClick={() => setViewerImage(img)}
                                          >
                                            <img src={img.dataUrl} alt={img.name} />
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    <div className="message-content">
                                      <Suspense
                                        fallback={<p className="preserve">{m.content}</p>}
                                      >
                                        <MarkdownMessage content={m.content} />
                                      </Suspense>
                                    </div>
                                    {m.role === "assistant" && (
                                      <div className="message-actions">
                                        <button
                                          type="button"
                                          aria-label={`Copiar mensaje de ${agentName}`}
                                          onClick={() => void copyMessage(m)}
                                        >
                                          {copiedId === m.id ? (
                                            <DoneIcon size={12} />
                                          ) : (
                                            <CopyIcon size={12} />
                                          )}
                                          {copiedId === m.id ? "Copiado" : "Copiar"}
                                        </button>
                                        {typeof window !== "undefined" &&
                                          "speechSynthesis" in window && (
                                            <button
                                              type="button"
                                              aria-pressed={speakingId === m.id}
                                              aria-label={
                                                speakingId === m.id
                                                  ? "Detener lectura"
                                                  : "Leer en voz alta"
                                              }
                                              onClick={() => toggleSpeak(m)}
                                            >
                                              <SpeakerIcon size={12} />
                                              {speakingId === m.id ? (
                                                <span className="speak-eq" aria-hidden="true">
                                                  <i />
                                                  <i />
                                                  <i />
                                                </span>
                                              ) : (
                                                "Leer en voz alta"
                                              )}
                                            </button>
                                          )}
                                      </div>
                                    )}
                                  </article>
                                </Fragment>
                              );
                            })}
                            {pending
                              .filter((p) => runs.some((r) => r.id === p.runId))
                              .map((p) => (
                                <PermissionCard
                                  key={p.id}
                                  permission={p}
                                  busy={busy}
                                  act={act}
                                />
                              ))}
                            {sessionReleases.map((release) => (
                              <article
                                className="chat-delivery"
                                key={release.id}
                                aria-label="Entrega del cambio"
                              >
                                <strong>
                                  {release.status === "ready"
                                    ? "Tu vista previa está lista"
                                    : release.status === "published"
                                      ? "Cambio publicado"
                                      : release.status === "superseded"
                                        ? "Candidato reemplazado"
                                        : release.status === "failed"
                                          ? "No se pudo preparar la vista previa"
                                          : "Preparando tu cambio"}
                                </strong>
                                <p>
                                  Rama <code>{release.branch}</code> · commit{" "}
                                  <code>{release.commit.slice(0, 8)}</code>
                                </p>
                                <div className="button-row">
                                  {release.prUrl && (
                                    <a
                                      href={release.prUrl + "/files"}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Ver cambios del PR #{release.prNumber}
                                    </a>
                                  )}
                                  {release.previewUrl &&
                                    ["ready", "approved", "publishing"].includes(
                                      release.status,
                                    ) && (
                                      <a
                                        href={release.previewUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        Abrir preview verificada
                                      </a>
                                    )}
                                  <button
                                    className="text-button"
                                    onClick={() => nav("releases")}
                                  >
                                    Ver publicación
                                  </button>
                                </div>
                                {release.status === "superseded" && (
                                  <p>
                                    El staging compartido está reservado para otro
                                    candidato. El PR conserva estos cambios.
                                  </p>
                                )}
                                {release.error && <p role="alert">{release.error}</p>}
                              </article>
                            ))}
                            {!session && (
                              <article className="chat-welcome">
                                <Mark />
                                <h2>Habla con Daedalus</h2>
                                <p>
                                  Cuéntame qué quieres crear, mejorar o resolver.
                                  Exploraremos la idea antes de preparar el prompt.
                                </p>
                                <div className="chat-agents">
                                  <span>{plannerLabel} · ideas y planeación</span>
                                  <span>OpenCode · código y revisión</span>
                                </div>
                                <div className="idea-chips">
                                  {[
                                    "Planea una tarea para…",
                                    "Crea un mapa mental de…",
                                    "Revisa qué está en espera",
                                  ].map((idea) => (
                                    <button
                                      key={idea}
                                      type="button"
                                      onClick={() => {
                                        setMessage(idea);
                                        requestAnimationFrame(() =>
                                          chatInput.current?.focus(),
                                        );
                                      }}
                                    >
                                      {idea}
                                    </button>
                                  ))}
                                </div>
                              </article>
                            )}
                            {session && state && (
                              <ActivityLogCard
                                key={session.id}
                                state={state}
                                session={session}
                                onReview={(entry) => {
                                  setSessionId(session.id);
                                  setNewChat(false);
                                  setPage("workshop");
                                  setSupportPanel(
                                    entry.target === "proposal"
                                      ? "proposal"
                                      : "activity",
                                  );
                                }}
                              />
                            )}
                            {hasActive && (hasBlocking || orphanBanner) && (
                              orphanBanner ? (
                                <div
                                  className="chat-progress chat-progress-orphan"
                                  role="status"
                                >
                                  <span className="progress-text">
                                    <WarningIcon size={16} />
                                    Sin conexión con tu equipo · ejecución huérfana
                                  </span>
                                  <button
                                    className="text-button"
                                    onClick={() => setSupportPanel("activity")}
                                  >
                                    Revisar
                                  </button>
                                  {session && (
                                    <button
                                      className="text-button"
                                      disabled={busy}
                                      onClick={() =>
                                        safe(() =>
                                          act(
                                            "/sessions/" + session.id + "/recover",
                                            {},
                                          ),
                                        )
                                      }
                                    >
                                      Cancelar y continuar
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div className="chat-progress" role="status">
                                  <span className="progress-text">
                                    <AgentMark
                                      id={
                                        progressRun
                                          ? `${progressRun.kind}:${session?.id ?? "new"}`
                                          : `assistant:${session?.id ?? "new"}`
                                      }
                                      label={progressLabel}
                                      working={progressRun?.status !== "uncertain" && progressConnectorOnline}
                                      size={16}
                                    />
                                    {progressLabel}
                                    {progressElapsed != null &&
                                      !Number.isNaN(progressElapsed) &&
                                      ` · ${progressElapsed}s`}
                                  </span>
                                  <button
                                    className="text-button"
                                    onClick={() => setSupportPanel("activity")}
                                  >
                                    Ver actividad
                                  </button>
                                </div>
                              )
                            )}
                            {runs.filter((r) => r.kind === "planning").at(-1)
                              ?.status === "failed" && (
                              <div className="chat-error" role="alert">
                                <strong>No se pudo completar la respuesta</strong>
                                <p>
                                  {
                                    runs.filter((r) => r.kind === "planning").at(-1)
                                      ?.error
                                  }
                                </p>
                                <button
                                  className="text-button"
                                  onClick={() => setSupportPanel("activity")}
                                >
                                  Ver detalle
                                </button>
                              </div>
                            )}
                            {session?.phase === "paused" && executionApproved && (
                              <div className="chat-error" role="status">
                                <strong>El plan está pausado</strong>
                                <p>
                                  {
                                    session.tasks.filter(
                                      (task) => task.status === "completed",
                                    ).length
                                  }{" "}
                                  de {session.tasks.length} tareas completadas.
                                </p>
                                {canResume ? (
                                  <button
                                    className="primary"
                                    disabled={busy}
                                    onClick={resumePlan}
                                  >
                                    Continuar plan aprobado
                                  </button>
                                ) : (
                                  <button
                                    className="text-button"
                                    onClick={() => setSupportPanel("activity")}
                                  >
                                    Revisar tareas y bloqueos
                                  </button>
                                )}
                              </div>
                            )}
                            {version && (
                              <button
                                className="text-button"
                                onClick={() => setSupportPanel("proposal")}
                              >
                                {executionApproved
                                  ? `Revisar propuesta v${version.version}`
                                  : `Revisar propuesta v${version.version} para ejecutar`}
                                <ArrowRight size={14} />
                              </button>
                            )}
                          </>
                        </div>
                      </div>
                      <Composer
                        message={message}
                        onChange={setMessage}
                        onSubmit={(e) => safe(() => send(e))}
                        busy={busy}
                        hasActive={hasBlocking}
                        orphanReason={orphanBanner ? orphanReason : undefined}
                        onReviewActive={() => setSupportPanel("activity")}
                        canSubmitProject={!!targetProject}
                        inputRef={chatInput}
                        projects={state.projects}
                        targetProject={targetProject}
                        onSelectProject={(id) => {
                          setChatProjectId(id);
                          setNewChat(true);
                        }}
                        showTray={!session || session.messages.length === 0}
                        connectLabel={
                          planningConnector?.usage?.connected ??
                          catalogConnector?.usage?.connected
                            ? "OpenCode Go conectado"
                            : planningConnector?.usage || catalogConnector?.usage
                              ? "OpenCode Go sin conexión"
                              : undefined
                        }
                        onOpenConnections={() => nav("connections")}
                        models={catalogConnector?.models}
                        selection={catalogSelection}
                        act={act}
                        onNewChat={startChat}
                        onGoWaiting={() => {
                          setPage("workshop");
                          setShowWaiting(true);
                        }}
                        onOpenVisual={() => {
                          nav("workshop");
                          setSupportPanel("visual");
                        }}
                        images={chatImages}
                        onImagesChange={setChatImages}
                        onFocusProjectSelector={() => {
                          setMobileNav(true);
                          requestAnimationFrame(() =>
                            requestAnimationFrame(() => {
                              const toggle = document.querySelector<HTMLButtonElement>(
                                '[aria-controls="sidenav-projects-list"]',
                              );
                              toggle?.scrollIntoView({ block: "nearest" });
                              toggle?.focus();
                            }),
                          );
                        }}
                      />
                      <dialog
                        ref={viewerRef}
                        className="image-viewer"
                        aria-label={
                          viewerImage ? `Imagen: ${viewerImage.name}` : "Imagen adjunta"
                        }
                        onClose={() => setViewerImage(null)}
                      >
                        {viewerImage && (
                          <>
                            <img src={viewerImage.dataUrl} alt={viewerImage.name} />
                            <p className="image-viewer-name">{viewerImage.name}</p>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setViewerImage(null)}
                            >
                              Cerrar
                            </button>
                          </>
                        )}
                      </dialog>
                    </section>
                    {supportPanel && (
                      <aside
                        className="context-panel"
                        aria-label="Contexto de la conversación"
                      >
                        <div className="context-heading">
                          <div className="context-tabs" aria-label="Vistas de contexto">
                            <button
                              aria-pressed={supportPanel === "proposal"}
                              onClick={() => setSupportPanel("proposal")}
                            >
                              Propuesta
                            </button>
                            <button
                              aria-pressed={supportPanel === "flow"}
                              onClick={() => setSupportPanel("flow")}
                            >
                              Flujo
                            </button>
                            <button
                              aria-pressed={supportPanel === "visual"}
                              onClick={() => setSupportPanel("visual")}
                            >
                              Visual
                            </button>
                            <button
                              aria-pressed={supportPanel === "activity"}
                              onClick={() => setSupportPanel("activity")}
                            >
                              Agentes
                            </button>
                          </div>
                          <button
                            className="icon-button"
                            aria-label="Cerrar contexto"
                            title="Cerrar panel"
                            onClick={() => {
                              setSupportPanel(null);
                              chatInput.current?.focus();
                            }}
                          >
                            <CloseIcon size={16} />
                          </button>
                        </div>
                        {supportPanel === "flow" ? (
                          <section
                            className="canvas-region"
                            aria-label="Lienzo de ideas"
                          >
                            {session ? (
                              <Flow
                                compact
                                session={session}
                                selected={selected}
                                onSelect={(id) => {
                                  setSelected(id);
                                  setSupportPanel("proposal");
                                }}
                              />
                            ) : (
                              <WorkflowGuide />
                            )}
                            <div className="canvas-caption">
                              Ideas, alternativas y decisiones
                            </div>
                          </section>
                        ) : supportPanel === "visual" ? (
                          <section
                            className="canvas-region"
                            aria-label="Visual de la sesión"
                          >
                            <Suspense fallback={null}>
                              <VisualPanel
                                visuals={
                                  session
                                    ? (state.visuals ?? []).filter(
                                        (v) => v.sessionId === session.id,
                                      )
                                    : []
                                }
                                state={state}
                                session={session}
                                onSelectSession={(id) => {
                                  if (!state.sessions.some((s) => s.id === id)) return;
                                  setSessionId(id);
                                  setNewChat(false);
                                  setPage("workshop");
                                  setSupportPanel("activity");
                                }}
                              />
                            </Suspense>
                          </section>
                        ) : supportPanel === "activity" ? (
                          <div className="context-activity">
                            <h2>Actividad de los agentes</h2>
                            {pending
                              .filter((p) => runs.some((r) => r.id === p.runId))
                              .map((p) => (
                                <PermissionCard
                                  key={p.id}
                                  permission={p}
                                  busy={busy}
                                  act={act}
                                />
                              ))}
                            {!runs.length ? (
                              <Empty title="Sin agentes en ejecución">
                                Escribe tu petición para comenzar. Codex implementa
                                después de tu aprobación.
                              </Empty>
                            ) : (
                              <>
                                {(session?.tasks ?? []).map((task) => {
                                  const taskRuns = runs.filter((r) => r.taskId === task.id);
                                  if (!taskRuns.length) return null;
                                  return (
                                    <section className="task-lane" key={task.id} aria-label={`Carril ${task.title}`}>
                                      <h3>{task.title} <span>{task.status}</span></h3>
                                      {taskRuns.slice().reverse().map((run) => (
                                        <RunCard key={run.id} run={run} state={state} act={act} />
                                      ))}
                                    </section>
                                  );
                                })}
                                {runs.filter((r) => !r.taskId || !(session?.tasks ?? []).some((t) => t.id === r.taskId)).slice().reverse().map((run) => (
                                  <RunCard key={run.id} run={run} state={state} act={act} />
                                ))}
                              </>
                            )}
                            {session && activeRuns.length > 0 && (
                              <button
                                onClick={() =>
                                  safe(() =>
                                    act("/sessions/" + session.id + "/cancel", {}),
                                  )
                                }
                              >
                                <Square size={14} /> Cancelar sesión
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="rail-body">
                              {selectedNode ? (
                                <>
                                  <button
                                    className="back-link"
                                    onClick={() => setSelected(undefined)}
                                  >
                                    <ArrowLeft size={13} />
                                    Volver a la propuesta
                                  </button>
                                  <span className="detail-type">Nodo seleccionado</span>
                                  <h2>{selectedNode.title}</h2>
                                  <p className="preserve">{selectedNode.content}</p>
                                  <div className="button-row">
                                    <button
                                      onClick={() =>
                                        safe(() =>
                                          act("/sessions/" + session!.id + "/node", {
                                            id: selectedNode.id,
                                            collapsed: !selectedNode.collapsed,
                                          }),
                                        )
                                      }
                                    >
                                      {selectedNode.collapsed ? "Expandir" : "Contraer"}{" "}
                                      rama
                                    </button>
                                    <button onClick={() => setModal("branch")}>
                                      <GitBranch size={14} />
                                      Ramificar
                                    </button>
                                  </div>
                                </>
                              ) : version ? (
                                <>
                                  <div className="version-label">
                                    <span className="line-dot" />
                                    Propuesta v{version.version}
                                    <code>{version.digest.slice(0, 8)}</code>
                                  </div>
                                  <h2>{version.proposal.objective}</h2>
                                  <p>{version.proposal.scope}</p>
                                  <h3>Alternativas</h3>
                                  {version.proposal.alternatives.map((a, i) => (
                                    <article className="alternative" key={i}>
                                      <span className="alternative-number">
                                        {String(i + 1).padStart(2, "0")}
                                      </span>
                                      <div>
                                        <strong>{a.title}</strong>
                                        <p>{a.explanation}</p>
                                        <small>{a.tradeoffs}</small>
                                      </div>
                                    </article>
                                  ))}
                                  <h3>Dirección recomendada</h3>
                                  <p className="recommendation">
                                    {version.proposal.recommendation}
                                  </p>
                                  <h3>Crítica previa</h3>
                                  <p>{version.proposal.critique}</p>
                                  <label
                                    className="field-label"
                                    htmlFor="approved-prompt"
                                  >
                                    Prompt para Codex
                                  </label>
                                  <textarea
                                    id="approved-prompt"
                                    className="prompt-editor"
                                    value={draft}
                                    onChange={(e) => setDraft(e.target.value)}
                                    readOnly={hasBlocking}
                                  />
                                  {draft !== version.proposal.prompt && (
                                    <button
                                      disabled={busy || hasBlocking || !draft.trim()}
                                      onClick={() =>
                                        safe(() =>
                                          act(
                                            "/sessions/" + session!.id + "/proposal",
                                            {
                                              ...version.proposal,
                                              prompt: draft,
                                            },
                                          ),
                                        )
                                      }
                                    >
                                      Guardar nueva versión
                                    </button>
                                  )}
                                  <div className="scope-note">
                                    <ShieldCheck size={16} />
                                    <span>
                                      {version.proposal.tasks.length} tareas · Hasta 3
                                      ejecutores.
                                      <br />
                                      El conector creará commits locales para integrar
                                      tareas; sin push ni despliegue automático.
                                    </span>
                                  </div>
                                  <details className="task-plan">
                                    <summary>
                                      Tareas, áreas y criterios de aceptación
                                    </summary>
                                    {version.proposal.tasks.map((t) => (
                                      <article key={t.id}>
                                        <h3>{t.title}</h3>
                                        <p>{t.prompt}</p>
                                        <p>
                                          <strong>Áreas:</strong>{" "}
                                          {t.areas.join(", ") || "Proyecto autorizado"}
                                        </p>
                                        <p>
                                          <strong>Skills:</strong>{" "}
                                          {t.skills.join(", ") ||
                                            "Sin skills adicionales"}
                                        </p>
                                        <p>
                                          <strong>Depende de:</strong>{" "}
                                          {t.dependsOn.join(", ") || "Sin dependencias"}
                                        </p>
                                        <ul>
                                          {t.acceptance.map((a, i) => (
                                            <li key={i}>{a}</li>
                                          ))}
                                        </ul>
                                      </article>
                                    ))}
                                  </details>
                                  {session.versions.length > 1 && (
                                    <details className="task-plan">
                                      <summary>
                                        Versiones anteriores (
                                        {session.versions.length - 1})
                                      </summary>
                                      {session.versions
                                        .slice(0, -1)
                                        .reverse()
                                        .map((v) => (
                                          <article key={v.version}>
                                            <h3>
                                              Versión {v.version} ·{" "}
                                              {v.proposal.objective}
                                            </h3>
                                            <p>{v.proposal.recommendation}</p>
                                            <pre>{v.proposal.prompt}</pre>
                                            <small>
                                              Digest: {v.digest.slice(0, 12)}
                                            </small>
                                          </article>
                                        ))}
                                    </details>
                                  )}
                                </>
                              ) : (
                                <>
                                  <div className="rail-intro">
                                    <span className="intro-symbol">
                                      <Mark />
                                    </span>
                                    <h2>
                                      {session
                                        ? "Dale una dirección"
                                        : "Una buena idea merece un buen plan."}
                                    </h2>
                                    <p>
                                      {session
                                        ? "Cuéntale al planificador qué debe explorar. Aquí aparecerán las alternativas y la recomendación."
                                        : "Daedalus conecta la exploración con la ejecución. Tú eliges el camino y apruebas el trabajo."}
                                    </p>
                                  </div>
                                  <div className="process-owner">
                                    <span>Explorar y planear</span>
                                    <strong>{plannerLabel}</strong>
                                  </div>
                                  <div className="process-owner">
                                    <span>Construir y revisar</span>
                                    <strong>
                                      Codex <small>con tu sesión de ChatGPT</small>
                                    </strong>
                                  </div>
                                  {!state.projects.length && (
                                    <div className="setup-callout">
                                      <Link2 size={17} />
                                      <p>
                                        Conecta tu equipo para elegir un proyecto y
                                        comenzar.
                                      </p>
                                      <button
                                        className="text-button"
                                        onClick={() => nav("connections")}
                                      >
                                        Configurar conexión
                                        <ArrowRight size={14} />
                                      </button>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                            {session &&
                              version &&
                              !selectedNode &&
                              supportPanel === "proposal" &&
                              !hasBlocking &&
                              !session.approvals.some(
                                (a) =>
                                  a.milestone === "execution" &&
                                  a.version === version.version &&
                                  a.decision === "approved",
                              ) &&
                              !["completed", "cancelled"].includes(session.phase) && (
                                <div className="approval-box">
                                  <label htmlFor="decision-reason">
                                    Comentario sobre tu decisión
                                  </label>
                                  <input
                                    id="decision-reason"
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    placeholder="Ajustes, límites o motivo"
                                  />
                                  <button
                                    className="primary"
                                    disabled={busy || draft !== version.proposal.prompt}
                                    onClick={() => safe(() => decide("approved"))}
                                  >
                                    <ShieldCheck size={16} />
                                    {session.approvals.some(
                                      (a) =>
                                        a.version === version.version &&
                                        a.milestone === "approach" &&
                                        a.decision === "approved",
                                    )
                                      ? "Aprobar prompt y ejecutar"
                                      : "Aprobar enfoque"}
                                  </button>
                                  <div className="decision-actions">
                                    <button
                                      className="text-button"
                                      disabled={busy || !reason.trim()}
                                      onClick={() => safe(() => decide("changes"))}
                                    >
                                      Solicitar cambios
                                    </button>
                                    <button
                                      className="text-button"
                                      disabled={busy}
                                      onClick={() => safe(() => decide("rejected"))}
                                    >
                                      Rechazar
                                    </button>
                                  </div>
                                </div>
                              )}
                          </>
                        )}
                      </aside>
                    )}
                  </div>
                  {!session && (
                    <div className="workshop-bottom">
                      <span>
                        <ShieldCheck size={15} />
                        Nada se ejecuta sin tu aprobación.
                      </span>
                      <button
                        className="text-button"
                        onClick={() => setModal("create")}
                      >
                        Empezar con una idea
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  )}
                </>
              )}
              {page === "execution" && (
                <section className="content-page">
                  {session && (
                    <div className="execution-summary">
                      <span>{session.title}</span>
                      <span>
                        {session.tasks.filter((t) => t.status === "completed").length} /{" "}
                        {session.tasks.length} tareas completadas
                      </span>
                      {activeRuns.length > 0 && (
                        <button
                          onClick={() =>
                            safe(() => act("/sessions/" + session.id + "/cancel", {}))
                          }
                        >
                          <Square size={13} />
                          Detener ejecución
                        </button>
                      )}
                      {canResume && (
                        <button disabled={busy} onClick={resumePlan}>
                          Continuar plan aprobado
                        </button>
                      )}
                    </div>
                  )}
                  {pending.map((p) => (
                    <PermissionCard key={p.id} permission={p} busy={busy} act={act} />
                  ))}
                  {!runs.length ? (
                    <Empty title="El trabajo empieza con tu decisión">
                      Aprueba primero el enfoque y después el prompt. Las tareas
                      aparecerán aquí cuando estén autorizadas.
                    </Empty>
                  ) : (
                    runs.map((r) => (
                      <RunCard key={r.id} run={r} state={state} act={act} />
                    ))
                  )}
                  {session && (
                    <>
                      <h2 className="section-title">Historial de aprobaciones</h2>
                      {session.approvals.length ? (
                        session.approvals
                          .slice()
                          .reverse()
                          .map((a) => (
                            <div className="approval-row" key={a.id}>
                              <ShieldCheck size={16} />
                              <span>
                                {a.milestone === "approach" ? "Enfoque" : "Ejecución"} ·
                                v{a.version}
                                <small>
                                  {a.explanation || "Sin comentario adicional"}
                                </small>
                              </span>
                              <span>
                                {a.decision === "approved"
                                  ? "Aprobado"
                                  : a.decision === "changes"
                                    ? "Cambios solicitados"
                                    : "Rechazado"}
                              </span>
                              <time>{stamp(a.createdAt)}</time>
                            </div>
                          ))
                      ) : (
                        <p className="subtle">Todavía no hay decisiones registradas.</p>
                      )}
                    </>
                  )}
                </section>
              )}
              {page === "console" && (
                <section className="content-page">
                  <div className="console-heading">
                    <span>
                      <Radio size={14} />
                      Registro persistente
                    </span>
                    <span>{state.events.length} eventos</span>
                  </div>
                  <div className="console-log">
                    {state.events.length ? (
                      state.events
                        .slice()
                        .reverse()
                        .map((e) => (
                          <div className="log-row" key={e.id}>
                            <time>{stamp(e.at)}</time>
                            <code>{e.type}</code>
                            <p>{e.message}</p>
                          </div>
                        ))
                    ) : (
                      <Empty title="El taller está en silencio">
                        Las conexiones, decisiones y ejecuciones dejarán su registro
                        aquí.
                      </Empty>
                    )}
                  </div>
                </section>
              )}
              {page === "releases" && (
                <Releases releases={state.releases ?? []} busy={busy} act={act} />
              )}
              {page === "skills" && (
                <section className="content-page">
                  <div className="section-intro">
                    <h2>Un oficio para cada tarea</h2>
                    <p>
                      Las skills se cargan cuando son pertinentes. Cada ejecución
                      conserva la revisión utilizada.
                    </p>
                  </div>
                  <div className="skill-list">
                    {skillLock.sources.map((s, i) => (
                      <article className="skill-row" key={s.id}>
                        <span className="skill-index">0{i + 1}</span>
                        <div>
                          <h2>{s.name}</h2>
                          <p>{s.purpose}</p>
                          <a href={s.repository} target="_blank" rel="noreferrer">
                            {s.repository.replace("https://github.com/", "")}
                            <ArrowRight size={12} />
                          </a>
                        </div>
                        <div className="skill-revision">
                          <span>Revisión fijada</span>
                          <code>{s.revision.slice(0, 10)}</code>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="scope-note">
                    <Layers size={17} />
                    <p>
                      La instalación conserva los archivos de licencia y los recursos de
                      cada fuente. Las actualizaciones requieren modificar el lock y
                      sincronizar de forma explícita.
                    </p>
                  </div>
                </section>
              )}
              {page === "connections" && (
                <Connections state={state} act={act} busy={busy} />
              )}
            </>
          )}
        </main>
      </div>
      {modal && state && (
        <Modal
          title={
            modal === "create"
              ? "Una nueva idea"
              : modal === "branch"
                ? "Explorar otro camino"
                : "Editar la propuesta"
          }
          close={closeModal}
        >
          {modal === "create" ? (
            <CreateForm
              state={state}
              busy={busy}
              initialProjectId={projectFilter}
              onConnect={() => {
                setModal(null);
                nav("connections");
              }}
              onSubmit={async (projectId, title, idea) => {
                const s = (await act("/sessions", {
                  projectId,
                  title,
                  idea,
                })) as Session;
                setSessionId(s.id);
                setNewChat(false);
                setSupportPanel(null);
                setPage("workshop");
                setModal(null);
              }}
            />
          ) : modal === "branch" && session ? (
            <BranchForm
              onSubmit={async (title, content) => {
                await act("/sessions/" + session.id + "/branch", {
                  parentId: selected ?? session.nodes[0].id,
                  title,
                  content,
                });
                setModal(null);
              }}
            />
          ) : version ? (
            <EditForm
              proposal={version.proposal}
              onSubmit={async (proposal) => {
                await act("/sessions/" + session!.id + "/proposal", proposal);
                setModal(null);
              }}
            />
          ) : null}
        </Modal>
      )}
    </div>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first =
      dialog.current?.querySelector<HTMLElement>("input,textarea,select") ??
      dialog.current?.querySelector<HTMLElement>("button");
    first?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "Tab") {
        const elements = Array.from(
          dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input,textarea,select,a[href]",
          ) ?? [],
        );
        const first = elements[0],
          last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", f);
    return () => {
      window.removeEventListener("keydown", f);
      previous?.focus();
    };
  }, [close]);
  return (
    <div className="modal-backdrop" onClick={close}>
      <section
        ref={dialog}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2 id="modal-title">{title}</h2>
          <button className="icon-button" aria-label="Cerrar diálogo" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function CreateForm({
  state,
  busy,
  initialProjectId,
  onSubmit,
  onConnect,
}: {
  state: Workspace;
  busy: boolean;
  initialProjectId?: string;
  onSubmit: (project: string, title: string, idea: string) => Promise<void>;
  onConnect: () => void;
}) {
  const [project, setProject] = useState(
      initialProjectId || state.projects[0]?.id || "",
    ),
    [title, setTitle] = useState(""),
    [idea, setIdea] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(project, title, idea).catch(() => {});
      }}
    >
      <p className="subtle">
        Describe el resultado que buscas. Las decisiones técnicas vienen después.
      </p>
      <label>
        Proyecto
        <select value={project} onChange={(e) => setProject(e.target.value)} required>
          <option value="" disabled>
            Elige un proyecto registrado
          </option>
          {state.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.rootLabel}
            </option>
          ))}
        </select>
      </label>
      {!state.projects.length && (
        <button className="text-button" type="button" onClick={onConnect}>
          Conectar un proyecto
          <ArrowRight size={14} />
        </button>
      )}
      <label>
        Nombre de la idea
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
          placeholder="¿Qué vamos a crear?"
        />
      </label>
      <label>
        Punto de partida
        <textarea
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          required
          rows={5}
          maxLength={30000}
          placeholder="El problema, para quién y qué debería cambiar…"
        />
      </label>
      <button className="primary" disabled={busy || !project}>
        Crear idea
        <ArrowRight size={15} />
      </button>
    </form>
  );
}
function BranchForm({
  onSubmit,
}: {
  onSubmit: (title: string, content: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(""),
    [content, setContent] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(title, content).catch(() => {});
      }}
    >
      <label>
        Nombre del camino
        <input required value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Idea o pregunta
        <textarea
          required
          rows={6}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </label>
      <button className="primary">
        Crear rama
        <GitBranch size={15} />
      </button>
    </form>
  );
}
function EditForm({
  proposal,
  onSubmit,
}: {
  proposal: Proposal;
  onSubmit: (proposal: Proposal) => Promise<void>;
}) {
  const [value, setValue] = useState(JSON.stringify(proposal, null, 2)),
    [error, setError] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const data = JSON.parse(value) as Proposal;
          void onSubmit(data).catch((err) => setError(err.message));
        } catch {
          setError("Revisa la sintaxis JSON.");
        }
      }}
    >
      <p>
        Modificar la propuesta creará una versión nueva y requerirá aprobarla de nuevo.
      </p>
      <label>
        Plan completo
        <textarea
          className="json-editor"
          rows={18}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary">Guardar nueva versión</button>
    </form>
  );
}
function Connections({
  state,
  act,
  busy,
}: {
  state: Workspace;
  act: (path: string, body?: unknown) => Promise<unknown>;
  busy: boolean;
}) {
  const [label, setLabel] = useState("Mi equipo"),
    [role, setRole] = useState<"connector" | "mcp">("connector"),
    [token, setToken] = useState(""),
    [copied, setCopied] = useState(false),
    [resetText, setResetText] = useState(""),
    [resetDone, setResetDone] = useState("");
  return (
    <section className="content-page connections">
      <div className="connection-grid">
        <div>
          <h2>Motores locales</h2>
          <p>
            El conector enlaza tu equipo con Daedalus mediante una conexión saliente. No
            abre puertos públicos.
          </p>
        </div>
        <div>
          {state.connectors.length ? (
            state.connectors.map((c) => (
              <article className="connector-card" key={c.id}>
                <div>
                  <strong>{c.name}</strong>
                  <span className="phase">
                    {Date.now() - Date.parse(c.lastSeen) < 45000
                      ? "Conectado"
                      : "Sin conexión"}
                  </span>
                </div>
                <p>
                  <span className={"status-dot " + (c.opencode ? "online" : "")} />
                  OpenCode · {c.model ?? "DeepSeek V4.1 Flash"}
                  {" · "}
                  {c.opencode ? "Disponible" : "No disponible"}
                </p>
                {c.planningModel && (
                  <p>
                    <span className={"status-dot " + (c.planning ? "online" : "")} />
                    Planeación · {c.planningModel}
                  </p>
                )}
                <p>
                  <span className={"status-dot " + (c.codex ? "online" : "")} />
                  Codex · sesión de ChatGPT
                </p>
                {c.usage && <UsagePanel usage={c.usage} />}
                {c.models && c.models.length > 0 && (
                  <EngineSelector
                    key={`${state.engines?.opencode?.updatedAt ?? ""}:${c.model}:${c.modelVariant}`}
                    models={c.models}
                    selection={
                      state.engines?.opencode ??
                      (c.model
                        ? {
                            model: c.model,
                            variant: c.modelVariant,
                            updatedAt: c.lastSeen,
                          }
                        : undefined)
                    }
                    act={act}
                    busy={busy}
                  />
                )}
                {c.error && <p className="run-error preserve">{c.error}</p>}
                <small>Última señal: {stamp(c.lastSeen)}</small>
              </article>
            ))
          ) : (
            <Empty title="Todavía no hay un equipo conectado">
              Inicia el conector local con una credencial de este panel.
            </Empty>
          )}
        </div>
      </div>
      <div className="connection-grid">
        <div>
          <h2>Preparar tu estación</h2>
          <p>
            Configuración inicial en Windows. Después, todo el trabajo se dirige desde
            este panel.
          </p>
        </div>
        <ol className="setup-steps">
          <li>
            <strong>Autentica los motores</strong>
            <code>codex login</code>
            <p>
              Elige ChatGPT. Inicia sesión en OpenCode Go con{" "}
              <code>npm run opencode:login</code> y arranca el servidor local con{" "}
              <code>npm run opencode:serve</code>.
            </p>
          </li>
          <li>
            <strong>Registra tus carpetas</strong>
            <p>
              Copia <code>connector.example.json</code> a{" "}
              <code>connector.local.json</code>. Define la URL de Daedalus y las raíces
              de tus proyectos.
            </p>
          </li>
          <li>
            <strong>Sincroniza las skills</strong>
            <code>npm run skills:sync</code>
          </li>
          <li>
            <strong>Inicia el conector</strong>
            <p>
              Guarda la credencial en <code>DAEDALUS_CONNECTOR_TOKEN</code> de tu
              entorno local.
            </p>
            <code>npm run connector</code>
            <p>
              En desarrollo local, el conector lee automáticamente su credencial de{" "}
              <code>.daedalus/</code>.
            </p>
          </li>
        </ol>
      </div>
      <div className="connection-grid">
        <div>
          <h2>Credenciales</h2>
          <p>
            Crea accesos separados para conectores y clientes MCP. Ninguno puede aprobar
            planes.
          </p>
          <p>
            Servidor MCP: <code>{location.origin}/mcp</code>
          </p>
        </div>
        <div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act("/credentials", { label, role })
                .then((r) => {
                  setToken((r as { token: string }).token);
                  setCopied(false);
                })
                .catch(() => {});
            }}
          >
            <label>
              Nombre
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
              />
            </label>
            <label>
              Tipo de acceso
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as "connector" | "mcp")}
              >
                <option value="connector">Conector local</option>
                <option value="mcp">Cliente MCP</option>
              </select>
            </label>
            <button disabled={busy}>Crear credencial</button>
          </form>
          {token && (
            <div className="token-result">
              <label>
                Credencial nueva · cópiala ahora
                <textarea readOnly value={token} aria-label="Credencial nueva" />
              </label>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(token).then(() => setCopied(true));
                }}
              >
                {copied ? <DoneIcon size={14} /> : <CopyIcon size={14} />}
                {copied ? "Copiada" : "Copiar"}
              </button>
              <button onClick={() => setToken("")}>Ocultar</button>
            </div>
          )}
          {state.credentials.map((c) => (
            <div className="credential-row" key={c.id}>
              <span>
                {c.label}
                <small>
                  {c.role} · {c.revokedAt ? "Revocada" : "Activa"}
                </small>
              </span>
              {!c.revokedAt && (
                <button
                  className="text-button"
                  onClick={() => {
                    void act("/credentials/" + c.id + "/revoke", {}).catch(() => {});
                  }}
                >
                  Revocar
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="connection-grid">
        <div>
          <h2>Mantenimiento</h2>
          <p>
            Borrar todos los chats elimina sesiones, ejecuciones, permisos,
            visuals, artefactos y eventos de chats. Conserva proyectos,
            conectores, credenciales, motores y ajustes. Es irreversible.
          </p>
        </div>
        <div>
          <label>
            Escribe BORRAR TODOS LOS CHATS para confirmar
            <input
              value={resetText}
              onChange={(e) => setResetText(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button
            disabled={busy || resetText !== "BORRAR TODOS LOS CHATS"}
            onClick={() => {
              void act("/workspace/reset-chats", { confirm: resetText })
                .then((r) => {
                  const removed = (r as { removed?: { sessions?: number } })
                    .removed;
                  setResetText("");
                  setResetDone(
                    `Chats borrados: ${removed?.sessions ?? 0} sesiones.`,
                  );
                })
                .catch(() => {});
            }}
          >
            <Square size={14} /> Borrar todos los chats
          </button>
          {resetDone && <p role="status">{resetDone}</p>}
        </div>
      </div>
    </section>
  );
}
