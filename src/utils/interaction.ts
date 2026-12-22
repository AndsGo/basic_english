import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type TouchEvent as ReactTouchEvent } from 'react';

type AnyKeyboardEvent = KeyboardEvent | ReactKeyboardEvent;

const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'radio', 'submit', 'reset']);

export function isImeComposing(event: AnyKeyboardEvent): boolean {
  if ('nativeEvent' in event) {
    return Boolean(event.nativeEvent.isComposing) || event.nativeEvent.keyCode === 229;
  }
  return Boolean(event.isComposing) || event.keyCode === 229;
}

export function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function isInteractiveControlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, textarea, select, summary, [role="button"], [contenteditable="true"]'));
}

export function isArrowCapturableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isTextEntryTarget(target)) return true;
  if (target.tagName === 'INPUT') {
    const type = ((target as HTMLInputElement).type || '').toLowerCase();
    if (type === 'radio' || type === 'range') return true;
  }
  return Boolean(target.closest('[role="radiogroup"], select'));
}

export interface HorizontalSwipeHandlers {
  onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
}

export function useHorizontalSwipe({
  onSwipeLeft,
  onSwipeRight,
  disabled = false,
  threshold = 48,
}: {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  disabled?: boolean;
  threshold?: number;
}): HorizontalSwipeHandlers {
  const startPoint = useRef<{ x: number; y: number } | null>(null);

  return {
    onTouchStart(event) {
      if (disabled || event.touches.length !== 1) {
        startPoint.current = null;
        return;
      }
      const touch = event.touches[0];
      startPoint.current = { x: touch.clientX, y: touch.clientY };
    },
    onTouchEnd(event) {
      if (disabled || !startPoint.current || event.changedTouches.length === 0) {
        startPoint.current = null;
        return;
      }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startPoint.current.x;
      const dy = touch.clientY - startPoint.current.y;
      startPoint.current = null;

      if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      if (dx < 0) {
        onSwipeLeft?.();
      } else {
        onSwipeRight?.();
      }
    },
    onTouchCancel() {
      startPoint.current = null;
    },
  };
}

export function useMobileTextFocus(): boolean {
  const [isMobileTextFocused, setIsMobileTextFocused] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateState = () => {
      const isMobileWidth = window.innerWidth < 900;
      const active = document.activeElement;
      const textFocused = isTextEntryTarget(active);
      const viewportShrunk = window.visualViewport
        ? window.visualViewport.height < window.innerHeight * 0.82
        : true;
      setIsMobileTextFocused(Boolean(isMobileWidth && textFocused && viewportShrunk));
    };

    const handleFocusIn = () => updateState();
    const handleFocusOut = () => {
      window.setTimeout(updateState, 50);
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', updateState);
    window.visualViewport?.addEventListener('resize', updateState);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', updateState);
      window.visualViewport?.removeEventListener('resize', updateState);
    };
  }, []);

  return isMobileTextFocused;
}
