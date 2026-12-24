import { useEffect, useRef, type RefObject } from 'react';

const focusableSelector = 'a[href], button, input, select, textarea, [tabindex]';

export function useModalFocus(
  dialogRef: RefObject<HTMLElement | null>,
  open: boolean,
  onEscape: () => void,
  returnFocusRef?: RefObject<HTMLElement | null>,
) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!open || !dialogRef.current) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current.focus({ preventScroll: true });

    function keepFocusInside(event: FocusEvent) {
      const dialog = dialogRef.current;
      if (
        dialog &&
        !dialog.inert &&
        event.target instanceof Node &&
        !dialog.contains(event.target)
      ) {
        dialog.focus({ preventScroll: true });
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      const dialog = dialogRef.current;
      if (!dialog || dialog.inert || event.defaultPrevented) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        escapeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) =>
          element.tabIndex >= 0 &&
          !element.matches(':disabled') &&
          !element.closest('[inert], [hidden]') &&
          element.getClientRects().length > 0 &&
          window.getComputedStyle(element).visibility === 'visible',
      );
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;

      if (!first) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
      } else if (
        !dialog.contains(active) ||
        active === dialog ||
        active === (event.shiftKey ? first : last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }

    // Loading and saving can remove or disable the focused control.
    const observer = new MutationObserver(() => {
      const dialog = dialogRef.current;
      if (dialog && !dialog.inert && !dialog.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true });
      }
    });
    observer.observe(dialogRef.current, {
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'inert'],
      childList: true,
      subtree: true,
    });

    document.addEventListener('focusin', keepFocusInside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', keepFocusInside);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const restoreTo = returnFocusRef?.current ?? opener;
      if (restoreTo?.isConnected) restoreTo.focus({ preventScroll: true });
    };
  }, [dialogRef, open, returnFocusRef]);
}
