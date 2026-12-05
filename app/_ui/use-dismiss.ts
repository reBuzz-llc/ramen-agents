// useDismiss: "close on Escape and on a press outside", for menus, popovers, drawers and dialogs.
import { useEffect, useRef, type RefObject } from "react";

export type DismissOpts = {
  /** The element that counts as "inside". With it, a pointer press outside closes too; without it, only Escape does. */
  ref?: RefObject<HTMLElement | null>;
  /** Focus this element after Escape closes (not after an outside press). */
  refocus?: RefObject<HTMLElement | null>;
  /** Where the Escape listener sits (default "window"). The outside press always listens on the document. */
  keyOn?: "window" | "document";
};

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/** The plain part, without React: attach the listeners and return the function that removes them. */
export function attachDismiss(onClose: () => void, opts: DismissOpts, win: Target, doc: Target): () => void {
  const esc = (e: Event) => {
    if ((e as KeyboardEvent).key !== "Escape") return;
    onClose();
    opts.refocus?.current?.focus();
  };
  const away = (e: Event) => {
    if (!opts.ref?.current?.contains(e.target as Node)) onClose();
  };
  const keyTarget = opts.keyOn === "document" ? doc : win;
  keyTarget.addEventListener("keydown", esc);
  if (opts.ref) doc.addEventListener("pointerdown", away);
  return () => {
    keyTarget.removeEventListener("keydown", esc);
    if (opts.ref) doc.removeEventListener("pointerdown", away);
  };
}

/** While `open`, Escape calls `onClose`; with `opts.ref`, so does a pointer press outside that element. */
export function useDismiss(open: boolean, onClose: () => void, opts: DismissOpts = {}) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const { ref, refocus, keyOn } = opts;
  useEffect(() => {
    if (!open) return;
    return attachDismiss(() => close.current(), { ref, refocus, keyOn }, window, document);
  }, [open, ref, refocus, keyOn]);
}
