// Single choice from a few options, built on a native radio group
// (fieldset + legend; arrow keys move between options).
import { useId } from "react";
import { Icon, type IconName } from "../shell/icons";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  name: string;
  /** Hide the legend visually (it stays the group's accessible name). */
  hideLabel?: boolean;
  disabled?: boolean;
  /** Id of an element that describes the whole group. */
  describedBy?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  label,
  name,
  hideLabel = false,
  disabled = false,
  describedBy,
}: SegmentedControlProps<T>) {
  const autoId = useId();

  return (
    <fieldset className="sw-segmented" disabled={disabled} aria-describedby={describedBy}>
      <legend className={hideLabel ? "sw-visually-hidden" : "sw-segmented__legend"}>{label}</legend>
      <div className="sw-segmented__options">
        {options.map((option) => {
          const id = `${autoId}-${option.value}`;
          const descriptionId = option.description ? `${id}-description` : undefined;
          const selected = option.value === value;
          return (
            <label key={option.value} htmlFor={id} className={selected ? "sw-segmented__option is-selected" : "sw-segmented__option"}>
              <input
                id={id}
                className="sw-segmented__input"
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                disabled={option.disabled}
                aria-describedby={descriptionId}
                onChange={() => onChange(option.value)}
              />
              {option.icon ? <Icon name={option.icon} size={18} /> : null}
              <span className="sw-segmented__text">
                <span className="sw-segmented__label">{option.label}</span>
                {option.description ? (
                  <span id={descriptionId} className="sw-segmented__description">
                    {option.description}
                  </span>
                ) : null}
              </span>
              {selected ? <Icon name="check" size={16} className="sw-segmented__check" /> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export default SegmentedControl;
