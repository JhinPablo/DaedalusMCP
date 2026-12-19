import type { ButtonHTMLAttributes, ReactNode } from "react";
import { SearchIcon } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
}

const ICON_SIZE: Record<ButtonSize, 14 | 16 | 20> = { sm: 14, md: 16, lg: 20 };

/** Botón «clean» propio (sin instaladores ni dependencias). */
export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  children,
  disabled,
  className,
  ...rest
}: ButtonProps) {
  const iconNode =
    icon === "search" ? <SearchIcon size={ICON_SIZE[size]} /> : icon;
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={
        `aui-btn aui-btn-${variant} aui-btn-${size}` + (className ? ` ${className}` : "")
      }
    >
      {loading && <span className="aui-btn-shimmer" aria-hidden="true" />}
      {!!iconNode && <span className="aui-btn-icon">{iconNode}</span>}
      <span className="aui-btn-label">{children}</span>
    </button>
  );
}
