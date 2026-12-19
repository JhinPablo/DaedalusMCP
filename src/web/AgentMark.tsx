const PALETTE = ["#3b82c4", "#d97742", "#c65b8a", "#4a9e6b", "#8a6fc9"] as const;
const POS = [0, 6.5, 13] as const;

export function fnv1a(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Patrón 3x3 espejado izq=der (columnas 0 y 2 iguales), >=5 activos, determinista. */
export function agentPattern(id: string): boolean[][] {
  const h = fnv1a(id || "agent");
  // 6 bits libres: cols 0..1 x filas 0..2
  const grid: boolean[][] = [0, 1, 2].map((row) =>
    [0, 1, 2].map((col) => {
      const bitIndex = row * 2 + (col === 2 ? 0 : col);
      return ((h >> bitIndex) & 1) === 1;
    }),
  );
  // Garantizar >=5: activar pares espejados (y centro) en orden fijo hasta llegar.
  const count = () => grid.flat().filter(Boolean).length;
  const order: Array<[number, number]> = [
    [1, 1], [0, 0], [1, 0], [2, 0], [0, 1], [2, 1],
  ];
  for (const [r, c] of order) {
    if (count() >= 5) break;
    grid[r][c] = true;
    if (c === 0) grid[r][2] = true;
  }
  return grid;
}

export function agentColor(id: string): string {
  return PALETTE[fnv1a(id || "agent") % PALETTE.length];
}

export function AgentMark({
  id,
  label,
  color,
  working = false,
  size = 16,
}: {
  id: string;
  label?: string;
  color?: string;
  working?: boolean;
  size?: number;
}) {
  const pattern = agentPattern(id);
  const fill = color ?? agentColor(id);
  const name = label ?? id;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      role="img"
      aria-label={name}
      className={"aui-agent-mark" + (working ? " aui-agent-mark-working" : "")}
      focusable="false"
    >
      <title>{name}</title>
      {pattern.map((rowArr, row) =>
        rowArr.map((on, col) =>
          on ? (
            <rect
              key={`${row}-${col}`}
              x={POS[col]}
              y={POS[row]}
              width="3"
              height="3"
              fill={fill}
              className={working ? "aui-agent-mark-cell" : undefined}
              style={
                working
                  ? { animationDelay: `${(col + row) * 90}ms` }
                  : undefined
              }
            />
          ) : null,
        ),
      )}
    </svg>
  );
}

export function PersonMark({ label = "Tú", size = 16 }: { label?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      role="img"
      aria-label={label}
      className="aui-agent-mark aui-person-mark"
      focusable="false"
    >
      <title>{label}</title>
      {POS.map((y, row) =>
        POS.map((x, col) => (
          <rect key={`${row}-${col}`} x={x} y={y} width="3" height="3" fill="var(--aui-ink)" />
        )),
      )}
    </svg>
  );
}
