// Presentational pieces for the /owner views. Data comes from OwnerDashboard's existing calls.
import type { ReactNode } from "react";
import "./ownerViews.css";

export interface NextStep {
  key: string;
  tone: "warn" | "bad" | "info";
  count: number;
  title: string;
  text: string;
  actionLabel: string;
  onAction: () => void;
  /** Disapproved listings: each with the admin's review note and its own edit button. */
  items?: { id: string; title: string; note: string; onEdit: () => void }[];
}

/** "What to do next". Only steps with a non-zero count are passed in; renders nothing when none remain. */
export function OwnerNextSteps({ steps }: { steps: NextStep[] }) {
  if (steps.length === 0) return null;
  return (
    <section className="onx-next" aria-labelledby="onx-next-title">
      <h2 id="onx-next-title">What to do next</h2>
      <div className="onx-next-grid">
        {steps.map((step) => (
          <article key={step.key} className={`onx-step ${step.tone}`}>
            <div className="onx-step-head">
              <strong className="onx-step-count">{step.count}</strong>
              <h3>{step.title}</h3>
            </div>
            <p>{step.text}</p>
            {step.items && step.items.length > 0 && (
              <ul className="onx-step-items">
                {step.items.map((item) => (
                  <li key={item.id}>
                    <div>
                      <span className="onx-step-item-title">{item.title}</span>
                      <span className="onx-step-item-note">Reviewer note: {item.note}</span>
                    </div>
                    <button type="button" className="onx-link" onClick={item.onEdit}>Edit listing</button>
                  </li>
                ))}
              </ul>
            )}
            {!step.items?.length && (
              <button type="button" className="onx-link" onClick={step.onAction}>{step.actionLabel}</button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function OwnerEmptyState({
  icon,
  text,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  text: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="onx-empty">
      <div className="onx-empty-icon" aria-hidden="true">{icon}</div>
      <p>{text}</p>
      <button type="button" className="onx-button" onClick={onAction}>{actionLabel}</button>
    </div>
  );
}

export function OwnerCardSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="onx-skeletons" aria-busy="true" aria-label="Loading your listings">
      {Array.from({ length: count }, (_, index) => (
        <div className="onx-skeleton" key={index}>
          <div className="onx-skeleton-photo" />
          <div className="onx-skeleton-line wide" />
          <div className="onx-skeleton-line" />
        </div>
      ))}
    </div>
  );
}
