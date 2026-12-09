import { useI18n } from "../i18n/I18nProvider";
import { Icon } from "./shell/icons";

export interface CompareItem {
  id: string;
  title: string;
}

interface CompareToggleProps {
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}

export function CompareToggle({ selected, disabled, onToggle }: CompareToggleProps) {
  const { t } = useI18n();

  return (
    <button
      type="button"
      className={selected ? "cmpw-toggle cmpw-toggle--selected" : "cmpw-toggle"}
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={selected}
      title={disabled ? t("tenant.compare.limit") : undefined}
    >
      <span className="cmpw-toggle__box" aria-hidden="true">
        {selected && <Icon name="check" size={12} />}
      </span>
      {t("tenant.compare.toggle")}
    </button>
  );
}

interface CompareBarProps {
  items: CompareItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onCompare: () => void;
}

export function CompareBar({ items, onRemove, onClear, onCompare }: CompareBarProps) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  const ready = items.length === 2;

  return (
    <div className="cmpw-bar" role="region" aria-label={t("tenant.compare.region")} data-print-hide>
      <div className="cmpw-bar__items">
        {items.map((item) => (
          <span className="cmpw-bar__chip" key={item.id}>
            <span className="cmpw-bar__chip-text">{item.title}</span>
            <button
              type="button"
              className="cmpw-bar__remove"
              onClick={() => onRemove(item.id)}
              aria-label={t("tenant.compare.remove", { title: item.title })}
            >
              <Icon name="close" size={14} />
            </button>
          </span>
        ))}
        {!ready && (
          <span className="cmpw-bar__hint" aria-live="polite">
            {t("tenant.compare.pickOne")}
          </span>
        )}
      </div>

      <div className="cmpw-bar__actions">
        <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={onClear}>
          {t("tenant.compare.clear")}
        </button>
        <button type="button" className="sw-btn sw-btn--primary sw-btn--sm" onClick={onCompare} disabled={!ready}>
          {t("tenant.compare.go")}
        </button>
      </div>
    </div>
  );
}
