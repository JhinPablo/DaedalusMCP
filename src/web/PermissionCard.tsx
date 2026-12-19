import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PermissionDetails, permissionDescription } from "./PermissionDetails";
import type { PermissionRequest } from "../shared/model";

export function PermissionCard({
  permission,
  busy,
  act,
}: {
  permission: PermissionRequest;
  busy: boolean;
  act: (path: string, body?: unknown) => Promise<unknown>;
}) {
  const questions =
    (
      permission.details as {
        questions?: Array<{
          id: string;
          question: string;
          options?: Array<{ label: string; description?: string }>;
        }>;
      }
    )?.questions ?? [];
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const question = permission.method === "item/tool/requestUserInput";
  function decide(decision: "accept" | "decline") {
    void act("/permissions/" + permission.id, { decision, answers }).catch(() => {});
  }
  return (
    <article className="permission-card">
      <div>
        <ShieldCheck size={20} />
        <h2>
          {question ? "Codex necesita una respuesta" : "Codex solicita tu autorización"}
        </h2>
      </div>
      <p>{permissionDescription(permission.description)}</p>
      {questions.map((q) => (
        <label key={q.id}>
          {q.question}
          {q.options?.length ? (
            <select
              value={answers[q.id]?.[0] ?? ""}
              onChange={(e) =>
                setAnswers((old) => ({ ...old, [q.id]: [e.target.value] }))
              }
            >
              <option value="" disabled>
                Selecciona una respuesta
              </option>
              {q.options.map((o) => (
                <option key={o.label} value={o.label}>
                  {o.label}
                  {o.description ? " · " + o.description : ""}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={answers[q.id]?.[0] ?? ""}
              onChange={(e) =>
                setAnswers((old) => ({ ...old, [q.id]: [e.target.value] }))
              }
            />
          )}
        </label>
      ))}
      <PermissionDetails details={permission.details} />
      <details>
        <summary>Ver datos técnicos originales (JSON)</summary>
        <pre>{JSON.stringify(permission.details, null, 2)}</pre>
      </details>
      {permission.method === "item/permissions/requestApproval" && (
        <p>
          Se puede autorizar la red solicitada. Las ampliaciones de escritura fuera del
          proyecto permanecen bloqueadas.
        </p>
      )}
      <div className="button-row">
        <button
          className="primary"
          disabled={busy || (question && questions.some((q) => !answers[q.id]?.[0]))}
          onClick={() => decide("accept")}
        >
          {question ? "Enviar respuestas" : "Permitir esta operación"}
        </button>
        <button disabled={busy} onClick={() => decide("decline")}>
          {question ? "Omitir" : "Denegar"}
        </button>
      </div>
    </article>
  );
}
