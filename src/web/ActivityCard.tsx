import { useEffect, useState } from "react";
import type { Session, Workspace } from "../shared/model";
import { buildActivityLog, type ActivityEntry } from "./activityLog";
import { AgentMark, PersonMark } from "./AgentMark";
import { ChevronIcon, DoneIcon, FileIcon, FolderIcon, WarningIcon } from "./icons";
import { relativeTime, stamp } from "./format";
import { Empty } from "./Empty";
import { Button } from "./Button";

function EntryRow({
  entry,
  onReview,
}: {
  entry: ActivityEntry;
  onReview?: (entry: ActivityEntry) => void;
}) {
  const isTask = entry.lane === "task";
  return (
    <li
      className={
        "aui-log-entry" +
        (isTask ? " aui-log-entry-task" : "") +
        (entry.needsUser ? " aui-log-entry-waiting" : "")
      }
    >
      <span className="aui-log-rail-node" aria-hidden="true" />
      <span className="aui-log-mark">
        {entry.isPerson ? (
          <PersonMark label={entry.markLabel} />
        ) : (
          <AgentMark id={entry.markId} label={entry.markLabel} working={entry.working} />
        )}
      </span>
      <span className="aui-log-body">
        <span className="aui-log-line">
          <strong>{entry.actor}</strong>
          <span className="aui-log-text">{entry.text.replace(`${entry.actor} · `, "")}</span>
          {entry.status === "completed" && (
            <span className="aui-badge aui-badge-done">
              <DoneIcon size={12} /> Hecho
            </span>
          )}
          {entry.needsUser && (
            <span className="aui-badge aui-badge-warning">
              <WarningIcon size={12} /> En espera
            </span>
          )}
        </span>
        {!!entry.files?.length && (
          <span className="aui-log-chips">
            {entry.files.slice(0, 4).map((f) => (
              <span className="aui-chip" key={f}>
                <FileIcon size={12} /> {f}
              </span>
            ))}
            {entry.diff && (
              <span className="aui-chip aui-chip-diff">
                +{entry.diff.added} −{entry.diff.deleted}
              </span>
            )}
          </span>
        )}
        {entry.detail && entry.kind === "run" && (
          <details className="aui-log-detail">
            <summary>Resultado</summary>
            <p>{entry.detail}</p>
          </details>
        )}
        {entry.target && onReview && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="aui-log-review"
            onClick={() => onReview(entry)}
          >
            Revisar
          </Button>
        )}
      </span>
      {entry.at && (
        <time className="aui-log-time" dateTime={entry.at} title={relativeTime(entry.at)}>
          {stamp(entry.at)}
        </time>
      )}
    </li>
  );
}

export function ActivityLogCard({
  state,
  session,
  onReview,
  defaultOpen = false,
}: {
  state: Workspace;
  session: Session;
  onReview?: (entry: ActivityEntry) => void;
  /** Colapsado por defecto en el chat; `true` solo para render completo (tests). */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    setOpen(defaultOpen);
  }, [session.id, defaultOpen]);
  const log = buildActivityLog(state, session);
  return (
    <section className="aui-activity-card" aria-label="Activity">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="aui-activity-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <strong>Activity</strong>
        <span className="aui-activity-title" title={log.title}>
          {log.title}
        </span>
        <span className="aui-activity-count">
          {log.total} {log.total === 1 ? "event" : "events"}
        </span>
        <ChevronIcon orientation={open ? "down" : "right"} size={16} />
      </Button>
      {open &&
        (log.total === 0 ? (
          <Empty title="Sin actividad todavía">
            Cuando haya mensajes, ejecuciones o permisos en esta sesión, aparecerán aquí.
          </Empty>
        ) : (
          <div className="aui-log-scroll">
            {log.sections.map((section) => (
              <div className="aui-log-section" key={section.id}>
                <h3>{section.title}</h3>
                <ul className="aui-log-list">
                  {section.entries.map((e) => (
                    <EntryRow key={e.id} entry={e} onReview={onReview} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
    </section>
  );
}

export { FolderIcon };
