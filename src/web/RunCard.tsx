import { useState } from "react";
import { ArrowDownToLine, Code2, GitBranch, RefreshCw } from "lucide-react";
import { canRetryPreflight } from "../shared/run-state";
import { runLabels } from "./format";
import type { AgentRun, Workspace } from "../shared/model";

export function RunCard({
  run,
  state,
  act,
}: {
  run: AgentRun;
  state: Workspace;
  act: (path: string, body?: unknown) => Promise<unknown>;
}) {
  const [evidence, setEvidence] = useState(""),
    [outcome, setOutcome] = useState<"completed" | "failed">("failed");
  return (
    <article className="run-card">
      <div className="run-heading">
        <span className={"run-icon " + run.status}>
          <Code2 size={19} />
        </span>
        <div>
          <h2>
            {run.kind === "planning"
              ? "Exploración y planeación"
              : run.kind === "review"
                ? "Revisión independiente"
                : (state.sessions
                    .find((s) => s.id === run.sessionId)
                    ?.tasks.find((t) => t.id === run.taskId)?.title ??
                  "Tarea de implementación")}
          </h2>
          <span>
            {run.model ??
              (run.kind === "planning"
                ? "Planificador de Daedalus"
                : "Codex · ChatGPT")}{" "}
            · <code>{run.id.slice(0, 8)}</code>
          </span>
        </div>
        <span className={"phase phase-" + run.status}>{runLabels[run.status]}</span>
      </div>
      {run.error && <p className="run-error">{run.error}</p>}
      {canRetryPreflight(run) && (
        <div className="retry-preflight">
          <p>La tarea falló durante la preparación; Codex no llegó a iniciarla.</p>
          <button
            onClick={() => void act("/runs/" + run.id + "/retry", {}).catch(() => {})}
          >
            <RefreshCw size={14} /> Reintentar preparación
          </button>
        </div>
      )}
      {run.status === "uncertain" && (
        <div>
          <p>
            Inspecciona la sesión local y el worktree. Daedalus conserva el estado y no
            repetirá esta ejecución.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act("/runs/" + run.id + "/reconcile", { outcome, evidence }).catch(
                () => {},
              );
            }}
          >
            <label>
              Evidencia de la inspección
              <textarea
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                required
                minLength={10}
                placeholder="Qué comprobaste en la sesión y los archivos locales"
              />
            </label>
            <label>
              Resultado comprobado
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as "completed" | "failed")}
              >
                <option value="failed">
                  Descartar esta ejecución; volver a planear
                </option>
                {run.kind !== "planning" && (
                  <option value="completed">
                    La tarea terminó; conservar el resultado
                  </option>
                )}
              </select>
            </label>
            <button disabled={evidence.trim().length < 10}>
              Registrar reconciliación
            </button>
          </form>
        </div>
      )}
      {run.branch && (
        <div className="run-branch">
          <GitBranch size={14} />
          <code>{run.branch}</code>
        </div>
      )}
      {run.worktree && (
        <details>
          <summary>Carpeta de trabajo</summary>
          <code className="break">{run.worktree}</code>
        </details>
      )}
      {run.output && (
        <details open={run.kind === "review"}>
          <summary>Resultado y pruebas</summary>
          <pre>{run.output}</pre>
        </details>
      )}
      {run.changes && (
        <details>
          <summary>Archivos y cambios</summary>
          <pre>{run.changes}</pre>
        </details>
      )}
      {state.artifacts
        .filter((a) => a.runId === run.id)
        .map((a) => (
          <a className="artifact-link" key={a.id} href={"/api/artifacts/" + a.id}>
            <ArrowDownToLine size={14} />
            {a.name}
          </a>
        ))}
    </article>
  );
}
