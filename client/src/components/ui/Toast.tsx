/* eslint-disable react-refresh/only-export-components -- ToastProvider and useToast live together by design (SPEC §6.3). */
// Short, non-blocking messages: useToast().show(message, tone).
// Announced through persistent live regions (polite for success/info,
// assertive for errors); timers pause while the toast is hovered or focused.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { Icon, type IconName } from "../shell/icons";

export type ToastTone = "success" | "error" | "info";

export interface ToastContextValue {
  show: (message: string, tone?: ToastTone) => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const ToastContext = createContext<ToastContextValue>({ show: () => {} });

const TONE_ICON: Record<ToastTone, IconName> = {
  success: "checkCircle",
  error: "alert",
  info: "info",
};

const DURATION: Record<ToastTone, number> = { success: 4000, info: 4500, error: 7000 };
const MAX_VISIBLE = 4;

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [politeText, setPoliteText] = useState("");
  const [assertiveText, setAssertiveText] = useState("");
  const nextId = useRef(0);
  const timers = useRef(new Map<number, number>());
  const toastsRef = useRef<ToastItem[]>([]);

  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((list) => list.filter((toast) => toast.id !== id));
    },
    [clearTimer],
  );

  const startTimer = useCallback(
    (id: number, tone: ToastTone) => {
      clearTimer(id);
      timers.current.set(id, window.setTimeout(() => dismiss(id), DURATION[tone]));
    },
    [clearTimer, dismiss],
  );

  const show = useCallback(
    (message: string, tone: ToastTone = "info") => {
      const text = message.trim();
      if (!text) return;
      // The same message already on screen: just keep it up longer.
      const existing = toastsRef.current.find((toast) => toast.message === text && toast.tone === tone);
      if (existing) {
        startTimer(existing.id, tone);
      } else {
        nextId.current += 1;
        const id = nextId.current;
        setToasts((list) => {
          const next = [...list, { id, message: text, tone }];
          for (const dropped of next.slice(0, Math.max(0, next.length - MAX_VISIBLE))) clearTimer(dropped.id);
          return next.slice(-MAX_VISIBLE);
        });
        startTimer(id, tone);
      }
      // Re-announce even when the text repeats: clear first, then set on the next frame.
      const setText = tone === "error" ? setAssertiveText : setPoliteText;
      setText("");
      window.setTimeout(() => setText(text), 50);
    },
    [clearTimer, startTimer],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => window.clearTimeout(timer));
      pending.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="sw-visually-hidden" aria-live="polite" aria-atomic="true">
        {politeText}
      </div>
      <div className="sw-visually-hidden" aria-live="assertive" aria-atomic="true">
        {assertiveText}
      </div>
      <div className="sw-toasts" data-print-hide>
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`sw-toast sw-toast--${toast.tone}`}
            onMouseEnter={() => clearTimer(toast.id)}
            onMouseLeave={() => startTimer(toast.id, toast.tone)}
            onFocus={() => clearTimer(toast.id)}
            onBlur={() => startTimer(toast.id, toast.tone)}
          >
            <Icon name={TONE_ICON[toast.tone]} size={18} className="sw-toast__icon" />
            <span className="sw-toast__message">{toast.message}</span>
            <button
              type="button"
              className="sw-toast__close"
              onClick={() => dismiss(toast.id)}
              aria-label={t("shell.dismissMessage")}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

export default ToastProvider;
