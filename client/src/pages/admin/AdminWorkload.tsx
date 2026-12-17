// Admin overview lead: the admin's own workload, limited to what their permissions allow.
import "./adminViews.css";

export interface WorkloadItem {
  key: string;
  count: number;
  title: string;
  text: string;
  actionLabel: string;
  onAction: () => void;
}

/** Items are permission-filtered by the caller; zero counts are dropped here. */
export function AdminWorkload({ items, loading }: { items: WorkloadItem[]; loading: boolean }) {
  const open = items.filter((item) => item.count > 0);

  return (
    <section className="awx-workload" aria-labelledby="awx-workload-title">
      <h2 id="awx-workload-title" className="adash-section-title">Your workload</h2>
      {loading ? (
        <div className="awx-grid" aria-busy="true">
          <div className="awx-card awx-skeleton" />
          <div className="awx-card awx-skeleton" />
        </div>
      ) : open.length === 0 ? (
        <div className="adash-empty awx-clear">
          <p className="adash-empty-title">Nothing is waiting on you.</p>
          <p className="adash-empty-text">
            {items.length === 0
              ? "Your account has no review or payment permissions. A super admin can change that."
              : "New items you can act on will show up here."}
          </p>
        </div>
      ) : (
        <div className="awx-grid">
          {open.map((item) => (
            <article key={item.key} className="awx-card">
              <strong className="awx-count">{item.count}</strong>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
              <button type="button" className="adash-link-btn" onClick={item.onAction}>{item.actionLabel}</button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default AdminWorkload;
