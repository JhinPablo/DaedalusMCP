import { stampDate } from "./format";
import type { UsageSnapshot } from "../shared/model";

const usageLabels = {
  rolling: "5 horas",
  weekly: "Semanal",
  monthly: "Mensual",
} as const;

export function UsagePanel({ usage }: { usage: UsageSnapshot }) {
  const connected =
    usage.connected && Date.now() - Date.parse(usage.lastAttemptAt) < 120000;
  return (
    <div className="usage-panel">
      <div className="usage-head">
        <strong>OpenCode Go</strong>
        <span className={"usage-state " + (connected ? "ok" : "warn")}>
          {connected ? "Actualizado" : "Sin conexión"}
        </span>
      </div>
      {usage.windows ? (
        <div className="usage-windows">
          {(["rolling", "weekly", "monthly"] as const).map((key) => {
            const window = usage.windows![key];
            return (
              <div className="usage-window" key={key}>
                <div className="usage-window-head">
                  <span>{usageLabels[key]}</span>
                  <span>{window.usedPercent.toFixed(0)}% usado</span>
                </div>
                <div
                  className="usage-bar"
                  role="progressbar"
                  aria-label={usageLabels[key]}
                  aria-valuenow={window.usedPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span style={{ width: `${window.usedPercent}%` }} />
                </div>
                <small>
                  {window.remainingPercent.toFixed(0)}% restante · Reinicia{" "}
                  {stampDate(window.resetsAt)}
                </small>
              </div>
            );
          })}
        </div>
      ) : (
        <p>Sin datos de uso todavía.</p>
      )}
      {usage.error && <p className="run-error preserve">{usage.error}</p>}
      <small>Última actualización: {stampDate(usage.updatedAt)}</small>
      {usage.local && (
        <small>
          Consumo local: {usage.local.prompts} solicitudes ·{" "}
          {(usage.local.tokens.input + usage.local.tokens.output).toLocaleString(
            "es-CO",
          )}{" "}
          tokens · ${usage.local.cost.toFixed(2)}
        </small>
      )}
    </div>
  );
}

