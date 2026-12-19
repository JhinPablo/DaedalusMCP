import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, MessageSquare, Pencil, Pin, PinOff, RotateCcw, X } from "lucide-react";
import { AddIcon, DeleteIcon, FolderIcon, MoreIcon, SearchIcon } from "./icons";
import {
  sessionActivityAt,
  sessionLastUserPreview,
  type Session,
} from "../shared/model";

export type ChatFilter = "active" | "archived" | "trash";
export type ChatAction = "rename" | "archive" | "restore" | "trash" | "pin";

import { phaseLabels, relativeTime } from "./format";

export { relativeTime };

type PinnedSession = Session & { pinnedAt?: string | null };

const pinnedAtOf = (s: Session): string | undefined => {
  const v = (s as PinnedSession).pinnedAt;
  return v ?? undefined;
};

export const matchesFilter = (s: Session, filter: ChatFilter) =>
  filter === "trash"
    ? !!s.deletedAt
    : filter === "archived"
      ? !!s.archivedAt && !s.deletedAt
      : !s.archivedAt && !s.deletedAt;

export function filterSessions(
  sessions: Session[],
  filter: ChatFilter,
  query: string,
) {
  const q = query.trim().toLowerCase();
  return sessions
    .filter((s) => matchesFilter(s, filter))
    .filter(
      (s) =>
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.content.toLowerCase().includes(q)),
    )
    .sort(
      (a, b) =>
        Date.parse(sessionActivityAt(b)) - Date.parse(sessionActivityAt(a)),
    );
}

export function pinnedSessions(sessions: Session[]): Session[] {
  return sessions
    .filter((s) => {
      const p = pinnedAtOf(s);
      return !!p && !Number.isNaN(Date.parse(p));
    })
    .sort(
      (a, b) =>
        Date.parse(pinnedAtOf(b) as string) - Date.parse(pinnedAtOf(a) as string),
    );
}

export function groupSessionsByProject(
  sessions: Session[],
  projectNames: Record<string, string> = {},
): Array<{ key: string; label: string; sessions: Session[] }> {
  const groups: Array<{ key: string; label: string; sessions: Session[] }> = [];
  const byKey = new Map<string, { key: string; label: string; sessions: Session[] }>();
  for (const s of sessions) {
    if (pinnedAtOf(s)) continue;
    const known = !!s.projectId && !!projectNames[s.projectId];
    const key = known ? s.projectId : "__chats__";
    const label = known ? projectNames[s.projectId] : "Chats";
    let group = byKey.get(key);
    if (!group) {
      group = { key, label, sessions: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.sessions.push(s);
  }
  return groups;
}

export function ChatHistory({
  sessions,
  currentId,
  projectNames = {},
  now = Date.now(),
  grouped = false,
  projectFilter = "",
  onOpen,
  onNewChat,
  onAction,
  onClose,
  onShowAllProjects,
}: {
  sessions: Session[];
  currentId?: string;
  projectNames?: Record<string, string>;
  now?: number;
  grouped?: boolean;
  projectFilter?: string;
  onOpen: (session: Session) => void;
  onNewChat: () => void;
  onAction: (action: ChatAction, session: Session, title?: string) => void;
  onClose?: () => void;
  onShowAllProjects?: () => void;
}) {
  const [filter, setFilter] = useState<ChatFilter>("active");
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const rows = useMemo(
    () => filterSessions(sessions, filter, query),
    [sessions, filter, query],
  );
  const tabs: Array<[ChatFilter, string]> = [
    ["active", "Activos"],
    ["archived", "Archivados"],
    ["trash", "Papelera"],
  ];

  const closeMenuAndRefocus = (sessionId: string) => {
    setOpenMenuId(null);
    document.getElementById(`chat-more-${sessionId}`)?.focus();
  };

  const renderRow = (s: Session) => {
    const preview = sessionLastUserPreview(s);
    const editing = editingId === s.id;
    const pinned = !!pinnedAtOf(s);
    const menuOpen = openMenuId === s.id;
    const close = () => setOpenMenuId(null);
    return (
      <article
        key={s.id}
        className={"chat-history-row " + (s.id === currentId ? "current" : "")}
      >
        <button
          className="chat-history-main"
          onClick={() => onOpen(s)}
          disabled={filter === "trash"}
        >
          <MessageSquare size={14} />
          <span className="chat-history-text">
            {editing ? (
              <input
                aria-label="Nuevo título del chat"
                value={draftTitle}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    onAction("rename", s, draftTitle.trim());
                    setEditingId(null);
                  }
                }}
              />
            ) : (
              <strong>{s.title}</strong>
            )}
            <small>
              {preview ? preview.replace(/\s+/g, " ").slice(0, 90) : "Sin mensajes"}
            </small>
            <small className="chat-history-meta">
              <span className={"phase phase-" + s.phase}>
                {phaseLabels[s.phase] ?? s.phase}
              </span>
              {relativeTime(sessionActivityAt(s), now)}
              {projectNames[s.projectId] ? ` · ${projectNames[s.projectId]}` : ""}
              {s.archivedAt && !s.deletedAt ? " · Archivada" : ""}
              {s.deletedAt ? " · En papelera" : ""}
            </small>
          </span>
        </button>
        <div className="chat-history-actions">
          {editing ? (
            <>
              <button
                onClick={() => {
                  onAction("rename", s, draftTitle.trim());
                  setEditingId(null);
                }}
              >
                Guardar
              </button>
              <button onClick={() => setEditingId(null)}>Cancelar</button>
            </>
          ) : (
            <>
              <button
                id={`chat-more-${s.id}`}
                className="chat-more-button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={`Más acciones para ${s.title}`}
                onClick={() => setOpenMenuId(menuOpen ? null : s.id)}
              >
                <MoreIcon size={16} />
              </button>
              <div
                className={"chat-row-menu" + (menuOpen ? " open" : "")}
                role="menu"
                aria-label={`Acciones para ${s.title}`}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    closeMenuAndRefocus(s.id);
                  }
                }}
              >
                <button
                  role="menuitem"
                  disabled={filter === "trash"}
                  onClick={() => {
                    close();
                    onOpen(s);
                  }}
                >
                  Abrir
                </button>
                <button
                  role="menuitem"
                  aria-label={`Renombrar ${s.title}`}
                  onClick={() => {
                    close();
                    setEditingId(s.id);
                    setDraftTitle(s.title);
                  }}
                >
                  <Pencil size={13} /> Renombrar
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    close();
                    onAction("pin", s);
                  }}
                >
                  {pinned ? <PinOff size={13} /> : <Pin size={13} />}
                  {pinned ? "Desfijar" : "Fijar"}
                </button>
                {filter === "trash" ? (
                  <button
                    role="menuitem"
                    onClick={() => {
                      close();
                      onAction("restore", s);
                    }}
                  >
                    <RotateCcw size={13} /> Restaurar
                  </button>
                ) : s.archivedAt ? (
                  <>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        onAction("restore", s);
                      }}
                    >
                      <ArchiveRestore size={13} /> Restaurar
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        onAction("trash", s);
                      }}
                    >
                      <DeleteIcon size={14} /> Eliminar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        onAction("archive", s);
                      }}
                    >
                      <Archive size={13} /> Archivar
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        onAction("trash", s);
                      }}
                    >
                      <DeleteIcon size={14} /> Eliminar
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </article>
    );
  };

  const renderList = () => {
    if (!rows.length) return null;
    if (!grouped || projectFilter) {
      return rows.map(renderRow);
    }
    // Grouped without project filter: pinned sessions appear only in the
    // "Fijados" section (active filter) and are excluded from project groups.
    const showPinned = filter === "active";
    const pinned = showPinned ? pinnedSessions(rows) : [];
    const pinnedIds = new Set(pinned.map((s) => s.id));
    const rest = showPinned ? rows.filter((s) => !pinnedIds.has(s.id)) : rows;
    const groups = groupSessionsByProject(rows, projectNames).filter(
      (g) => !showPinned || g.sessions.some((s) => !pinnedIds.has(s.id)),
    );
    // groupSessionsByProject already excludes pinned; when not showing the
    // pinned section (archived/trash) include those rows in their groups.
    const effectiveGroups = showPinned
      ? groups
      : groupSessionsByProject(
          rows.filter((s) => !pinnedAtOf(s)),
          projectNames,
        );
    // For archived/trash, pinned rows not covered above:
    if (!showPinned) {
      for (const s of rows) {
        if (!pinnedAtOf(s)) continue;
        const known = !!s.projectId && !!projectNames[s.projectId];
        const key = known ? s.projectId : "__chats__";
        const label = known ? projectNames[s.projectId] : "Chats";
        let g = effectiveGroups.find((x) => x.key === key);
        if (!g) {
          g = { key, label, sessions: [] };
          effectiveGroups.push(g);
        }
        g.sessions.push(s);
      }
    }
    return (
      <>
        {pinned.length ? (
          <section className="chat-history-group">
            <h3 className="chat-history-group-title">Fijados</h3>
            {pinned.map(renderRow)}
          </section>
        ) : null}
        {effectiveGroups.map((g) => (
          <section className="chat-history-group" key={g.key}>
            <h3 className="chat-history-group-title">
              <FolderIcon size={14} /> {g.label}
            </h3>
            {g.sessions.map(renderRow)}
          </section>
        ))}
      </>
    );
  };

  return (
    <aside id="chat-history" tabIndex={-1} className="chat-history" aria-label="Historial de chats">
      <div className="chat-history-heading">
        <h2>Historial de chats</h2>
        {onClose && (
          <button className="icon-button" aria-label="Cerrar historial" onClick={onClose}>
            <X size={16} />
          </button>
        )}
      </div>
      <button className="primary chat-history-new" onClick={onNewChat}>
        <AddIcon size={16} /> Nuevo chat
      </button>
      <label className="chat-history-search">
        <SearchIcon size={14} /> Buscar chats
        <input
          id="chat-search"
          aria-label="Buscar chats"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Título o mensaje…"
        />
      </label>
      <div className="chat-history-tabs" role="tablist" aria-label="Filtro de chats">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={filter === key}
            className={filter === key ? "active" : ""}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="chat-history-list">
        {rows.length ? (
          renderList()
        ) : (
          <div className="subtle chat-history-empty">
            <p>
              {filter === "trash"
                ? "La papelera está vacía."
                : filter === "archived"
                  ? "No hay chats archivados."
                  : onShowAllProjects
                    ? "Sin chats en este proyecto — ver todos los proyectos."
                    : "Aquí aparecerán tus chats."}
            </p>
            {onShowAllProjects && (
              <button
                className="text-button"
                onClick={() => {
                  setQuery("");
                  onShowAllProjects();
                }}
              >
                Ver todos los proyectos
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
