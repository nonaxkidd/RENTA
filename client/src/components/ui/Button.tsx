import type { ButtonHTMLAttributes } from "react";
import "./ui.css";

export function Button({
  tone = "primary",
  busy = false,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "secondary" | "danger" | "ghost"; busy?: boolean }) {
  return (
    <button {...props} className={`renta-btn ${tone} ${props.className ?? ""}`.trim()} disabled={props.disabled || busy}>
      {busy ? "Working…" : children}
    </button>
  );
}
