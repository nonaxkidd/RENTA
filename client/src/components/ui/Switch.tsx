// Accessible on/off switch: a button with role="switch" and aria-checked,
// labelled by a visible <label> and described by the optional description.
import { useId } from "react";

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  /** Hide the visible label (it stays the accessible name). */
  hideLabel?: boolean;
}

export function Switch({ checked, onChange, label, description, disabled = false, id, hideLabel = false }: SwitchProps) {
  const autoId = useId();
  const switchId = id ?? `switch-${autoId}`;
  const labelId = `${switchId}-label`;
  const descriptionId = description ? `${switchId}-description` : undefined;

  return (
    <div className={disabled ? "sw-switch-row sw-switch-row--disabled" : "sw-switch-row"}>
      <span className={hideLabel ? "sw-visually-hidden" : "sw-switch-row__text"}>
        <label id={labelId} htmlFor={switchId} className="sw-switch-row__label">
          {label}
        </label>
        {description ? (
          <span id={descriptionId} className="sw-switch-row__description">
            {description}
          </span>
        ) : null}
      </span>
      <button
        id={switchId}
        type="button"
        role="switch"
        className="sw-switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="sw-switch__thumb" aria-hidden="true" />
      </button>
    </div>
  );
}

export default Switch;
