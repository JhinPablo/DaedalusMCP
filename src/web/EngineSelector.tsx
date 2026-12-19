import { useState } from "react";
import { stampDate } from "./format";
import type { EngineSelection, ModelOption } from "../shared/model";

export function EngineSelector({
  models,
  selection,
  act,
  busy,
}: {
  models: ModelOption[];
  selection?: EngineSelection;
  act: (path: string, body?: unknown) => Promise<unknown>;
  busy: boolean;
}) {
  const [model, setModel] = useState(selection?.model ?? models[0]?.id ?? "");
  const chosen = models.find((m) => m.id === model);
  const variants = chosen?.variants ?? [];
  const [variant, setVariant] = useState(
    selection?.variant ?? (variants.includes("high") ? "high" : (variants[0] ?? "")),
  );
  return (
    <form
      className="engine-form"
      onSubmit={(e) => {
        e.preventDefault();
        void act("/engines/opencode", {
          model,
          variant: variant || undefined,
        }).catch(() => {});
      }}
    >
      <label>
        Modelo de planeación y revisión
        <select
          value={model}
          onChange={(e) => {
            const next = e.target.value;
            setModel(next);
            const options = models.find((m) => m.id === next)?.variants ?? [];
            setVariant(options.includes("high") ? "high" : (options[0] ?? ""));
          }}
        >
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.cost ? ` · $${m.cost.input}/$${m.cost.output} por Mtok` : ""}
            </option>
          ))}
        </select>
      </label>
      {variants.length > 0 && (
        <label>
          Modalidad de razonamiento
          <select value={variant} onChange={(e) => setVariant(e.target.value)}>
            {variants.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" disabled={busy}>
        Aplicar selección
      </button>
      {selection && (
        <small>
          Selección vigente: {selection.model}
          {selection.variant ? " · " + selection.variant : ""} ·{" "}
          {stampDate(selection.updatedAt)}
        </small>
      )}
    </form>
  );
}

