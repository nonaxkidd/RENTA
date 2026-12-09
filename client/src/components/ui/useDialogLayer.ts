// Shared behavior for modal layers (Modal, ConfirmDialog, the mobile nav drawer):
// a stack so only the top-most layer reacts, Escape to close, a Tab focus trap,
// initial focus, focus restore on close and body scroll lock.
import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=\"hidden\"])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable=\"false\"])",
  "[tabindex]:not([tabindex=\"-1\"])",
].join(",");

/** Visible, keyboard-focusable elements inside `root`, in DOM order. */
export function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) => {
    if (element.closest("[inert]")) return false;
    if (element.getAttribute("aria-hidden") === "true") return false;
    // Hidden elements have no layout boxes.
    return element.getClientRects().length > 0;
  });
}

const layerStack: symbol[] = [];
let scrollLocks = 0;
let savedOverflow = "";

function lockScroll(): void {
  if (scrollLocks === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLocks += 1;
}

function unlockScroll(): void {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = savedOverflow;
}

export interface DialogLayerOptions {
  /** Whether the layer is shown. */
  open: boolean;
  /** The element that holds the layer's content (focus is trapped inside it). */
  containerRef: RefObject<HTMLElement | null>;
  /** Called on Escape (only when this is the top-most layer). */
  onClose: () => void;
  /** Ignore Escape (e.g. while a request is running). */
  disableEscape?: boolean;
  /** Lock page scrolling while open (default true). */
  lockBodyScroll?: boolean;
  /**
   * Element to focus first. Default: the first `[data-autofocus]` element,
   * else the first focusable element that is not marked `data-skip-initial-focus`,
   * else the container itself.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Return focus to the element that was focused before opening (default true). */
  restoreFocus?: boolean;
}

/** Makes `containerRef` behave as an accessible modal layer while `open`. */
export function useDialogLayer({
  open,
  containerRef,
  onClose,
  disableEscape = false,
  lockBodyScroll = true,
  initialFocusRef,
  restoreFocus = true,
}: DialogLayerOptions): void {
  const onCloseRef = useRef(onClose);
  const disableEscapeRef = useRef(disableEscape);

  useEffect(() => {
    onCloseRef.current = onClose;
    disableEscapeRef.current = disableEscape;
  }, [onClose, disableEscape]);

  useEffect(() => {
    if (!open) return;
    const id = Symbol("dialog-layer");
    layerStack.push(id);
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (lockBodyScroll) lockScroll();

    // Initial focus once the content is in the DOM.
    const frame = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container || container.contains(document.activeElement)) return;
      const preferred =
        initialFocusRef?.current ??
        container.querySelector<HTMLElement>("[data-autofocus]") ??
        focusableElements(container).find((element) => !element.hasAttribute("data-skip-initial-focus")) ??
        container;
      preferred.focus({ preventScroll: false });
    });

    const isTop = () => layerStack[layerStack.length - 1] === id;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (disableEscapeRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const items = focusableElements(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!container.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      const index = layerStack.indexOf(id);
      if (index >= 0) layerStack.splice(index, 1);
      if (lockBodyScroll) unlockScroll();
      if (restoreFocus && previouslyFocused && previouslyFocused.isConnected) {
        // After React finishes removing the layer.
        window.setTimeout(() => {
          if (previouslyFocused.isConnected) previouslyFocused.focus({ preventScroll: true });
        }, 0);
      }
    };
  }, [open, containerRef, initialFocusRef, lockBodyScroll, restoreFocus]);
}
