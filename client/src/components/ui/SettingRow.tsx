// One settings line: label + description on the left, the control on the right
// (or below with `stacked`). Wraps under the text on narrow screens.
import { useId, type ReactNode } from "react";

export interface SettingRowProps {
  label: string;
  description?: ReactNode;
  /** id of the control the label belongs to. */
  htmlFor?: string;
  children: ReactNode;
  /** Put the control under the text instead of beside it. */
  stacked?: boolean;
  /** Id for the description element, so the control can reference it with aria-describedby. */
  descriptionId?: string;
}

export function SettingRow({ label, description, htmlFor, children, stacked = false, descriptionId }: SettingRowProps) {
  const autoId = useId();
  const labelId = `setting-${autoId}-label`;
  const descId = descriptionId ?? `setting-${autoId}-description`;

  return (
    <div
      className={stacked ? "sw-setting-row sw-setting-row--stacked" : "sw-setting-row"}
      role={htmlFor ? undefined : "group"}
      aria-labelledby={htmlFor ? undefined : labelId}
      aria-describedby={!htmlFor && description ? descId : undefined}
    >
      <div className="sw-setting-row__text">
        {htmlFor ? (
          <label id={labelId} htmlFor={htmlFor} className="sw-setting-row__label">
            {label}
          </label>
        ) : (
          <span id={labelId} className="sw-setting-row__label">
            {label}
          </span>
        )}
        {description ? (
          <div id={descId} className="sw-setting-row__description">
            {description}
          </div>
        ) : null}
      </div>
      <div className="sw-setting-row__control">{children}</div>
    </div>
  );
}

export default SettingRow;
