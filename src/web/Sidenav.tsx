import { useState, type ReactNode } from "react";
import { ArrowDownToLine, Layers, MessageSquare, Terminal } from "lucide-react";
import { ChatHistory, type ChatAction } from "./ChatHistory";
import { ChevronIcon, FolderIcon, HandIcon, SettingsIcon } from "./icons";
import { PersonMark } from "./AgentMark";
import type { Session } from "../shared/model";

export type SidenavPage =
  | "workshop"
  | "execution"
  | "console"
  | "skills"
  | "connections"
  | "releases";

export interface SidenavProps {
  page: SidenavPage;
  supportPanel?: "proposal" | "flow" | "visual" | "activity" | null;
  showWaiting?: boolean;
  waitingCount: number;
  pendingCount?: number;
  projects: Array<{ id: string; name: string }>;
  projectFilter: string;
  onProjectFilterChange: (projectId: string) => void;
  onNav: (page: SidenavPage) => void;
  onOpenSupport: (panel: "visual" | "activity") => void;
  onToggleWaiting: () => void;
  anyOnline?: boolean;
  sessions: Session[];
  currentId?: string;
  projectNames?: Record<string, string>;
  onOpenChat: (session: Session) => void;
  onNewChat: () => void;
  onChatAction: (action: ChatAction, session: Session, title?: string) => void;
  onShowAllProjects?: () => void;
}

function Row({
  label,
  ariaLabel,
  icon,
  current,
  expanded,
  badge,
  secondary,
  onClick,
}: {
  label: string;
  ariaLabel?: string;
  icon: ReactNode;
  current?: boolean;
  expanded?: boolean;
  badge?: number;
  secondary?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={"sidenav-row aui-focus-inside" + (current ? " current" : "")}
      aria-label={ariaLabel ?? label}
      aria-current={current ? "page" : undefined}
      aria-expanded={expanded}
      title={secondary ? `${label}: ${secondary}` : label}
      onClick={onClick}
    >
      <span className="sidenav-row-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="sidenav-row-label">{label}</span>
      {secondary ? (
        <span className="sidenav-row-secondary">{secondary}</span>
      ) : null}
      {!!badge && badge > 0 ? (
        <span className="sidenav-badge" aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

export function Sidenav({
  page,
  supportPanel,
  showWaiting = false,
  waitingCount,
  projects,
  projectFilter,
  onProjectFilterChange,
  onNav,
  onToggleWaiting,
  anyOnline = false,
  sessions,
  currentId,
  projectNames = {},
  onOpenChat,
  onNewChat,
  onChatAction,
  onShowAllProjects,
}: SidenavProps) {
  const [projectsOpen, setProjectsOpen] = useState(true);
  const selectedProject = projects.find((p) => p.id === projectFilter);
  const projectsSecondary = selectedProject
    ? selectedProject.name
    : projects.length
      ? `${projects.length} proyecto${projects.length === 1 ? "" : "s"}`
      : "Todos";
  const workshopCurrent =
    page === "workshop" && supportPanel !== "visual" && supportPanel !== "activity";

  return (
    <nav className="sidenav sidebar" aria-label="Navegación">
      <div className="sidenav-brand">
        <button
          type="button"
          className="sidenav-tile aui-focus-inside"
          title="Daedalus"
          aria-label="Daedalus"
          onClick={() => onNav("workshop")}
        >
          D
        </button>
        <span className="sidenav-brand-name">Daedalus</span>
        <button
          type="button"
          className="sidenav-account aui-focus-inside"
          title={
            anyOnline
              ? "Equipo conectado · Cuenta y conexiones"
              : "Conector sin conexión · Cuenta y conexiones"
          }
          aria-label="Cuenta y conexiones"
          onClick={() => onNav("connections")}
        >
          <span className="sidenav-account-mark">
            <PersonMark label="Tú" size={20} />
            <span
              className={"sidenav-status-dot" + (anyOnline ? " online" : "")}
              aria-hidden="true"
            />
          </span>
        </button>
      </div>

      <div className="sidenav-scroll">
        <div className="sidenav-primary">
          <Row
            label="Chats"
            icon={<MessageSquare size={17} />}
            current={workshopCurrent}
            onClick={() => onNav("workshop")}
          />
          <Row
            label="Te esperan"
            ariaLabel={
              waitingCount > 0
                ? `Te esperan, ${waitingCount} en espera`
                : "Te esperan"
            }
            icon={<HandIcon size={16} />}
            expanded={showWaiting}
            badge={waitingCount}
            onClick={onToggleWaiting}
          />
          <button
            type="button"
            className="sidenav-row sidenav-projects-toggle aui-focus-inside"
            aria-expanded={projectsOpen}
            aria-controls="sidenav-projects-list"
            title={`Proyectos: ${projectsSecondary}`}
            onClick={() => setProjectsOpen((v) => !v)}
          >
            <span className="sidenav-row-icon" aria-hidden="true">
              <FolderIcon size={16} />
            </span>
            <span className="sidenav-row-label">Proyectos</span>
            <span className="sidenav-row-secondary">{projectsSecondary}</span>
            <span
              className={
                "sidenav-chevron" + (projectsOpen ? " expanded" : "")
              }
              aria-hidden="true"
            >
              <ChevronIcon orientation="right" size={14} />
            </span>
          </button>
          {projectsOpen ? (
            <div className="sidenav-projects" id="sidenav-projects-list">
              <button
                type="button"
                className={
                  "sidenav-project-child aui-focus-inside" +
                  (!projectFilter ? " current" : "")
                }
                aria-current={!projectFilter ? "true" : undefined}
                onClick={() => onProjectFilterChange("")}
              >
                Todos los proyectos
              </button>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={
                    "sidenav-project-child aui-focus-inside" +
                    (projectFilter === p.id ? " current" : "")
                  }
                  aria-current={projectFilter === p.id ? "true" : undefined}
                  title={p.name}
                  onClick={() => onProjectFilterChange(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          ) : null}
          {/* Ejecución/Visual/Agentes ya no viven en la sidenav: Visual y Agentes
              están en las tabs del work area; Ejecución queda reflejada en Agentes + log. */}
          <Row
            label="Publicaciones"
            icon={<ArrowDownToLine size={17} />}
            current={page === "releases"}
            onClick={() => onNav("releases")}
          />
        </div>

        <ChatHistory
          grouped
          projectFilter={projectFilter}
          sessions={sessions}
          currentId={currentId}
          projectNames={projectNames}
          onOpen={onOpenChat}
          onNewChat={onNewChat}
          onAction={onChatAction}
          onShowAllProjects={onShowAllProjects}
        />
      </div>

      <div className="sidenav-secondary">
        <Row
          label="Consola"
          icon={<Terminal size={17} />}
          current={page === "console"}
          onClick={() => onNav("console")}
        />
        <Row
          label="Biblioteca de skills"
          icon={<Layers size={17} />}
          current={page === "skills"}
          onClick={() => onNav("skills")}
        />
        <Row
          label="Conexiones"
          icon={<SettingsIcon size={16} />}
          current={page === "connections"}
          onClick={() => onNav("connections")}
        />
      </div>
    </nav>
  );
}
