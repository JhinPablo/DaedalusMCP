import type { ReactNode } from "react";

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty-block">
      <strong>{title}</strong>
      <div>{children}</div>
    </div>
  );
}
