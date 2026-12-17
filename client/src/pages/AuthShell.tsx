import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import "./Auth.css";

const TRUST_LINES = [
  "Every listing is reviewed before it goes live.",
  "Exact addresses are shared only after a confirmed reservation.",
  "You pay the down payment only after the owner accepts.",
];

export function AuthShell({
  headline,
  eyebrow,
  title,
  lead,
  children,
  footer,
}: {
  headline: ReactNode;
  eyebrow: string;
  title: string;
  lead: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="auth-page">
      <aside className="auth-brand">
        <Link to="/" className="auth-logo" aria-label="RENTA home">
          <span className="auth-logo-mark">R.</span>
          <span className="auth-logo-name">RENTA</span>
        </Link>
        <div className="auth-brand-body">
          <p className="auth-brand-eyebrow">Long-term rentals · Calapan City</p>
          <h1>{headline}</h1>
          <ul className="auth-trust">
            {TRUST_LINES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          <Link to="/" className="auth-home-link">← Back to home</Link>
          <header className="auth-heading">
            <p className="auth-eyebrow">{eyebrow}</p>
            <h2>{title}</h2>
            <p>{lead}</p>
          </header>
          {children}
          {footer}
        </div>
      </main>
    </div>
  );
}

export function AuthNotice({ text, tone }: { text: string; tone: "error" | "info" }) {
  if (!text) return null;
  return (
    <div className={`auth-notice ${tone}`} role={tone === "error" ? "alert" : "status"} aria-live="polite">
      {text}
    </div>
  );
}

export default AuthShell;
