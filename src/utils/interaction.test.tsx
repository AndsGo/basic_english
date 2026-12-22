import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isArrowCapturableTarget,
  isImeComposing,
  isInteractiveControlTarget,
  isTextEntryTarget,
  useHorizontalSwipe,
} from './interaction';

afterEach(() => cleanup());

function SwipeHarness({ onLeft, onRight, disabled = false }: { onLeft: () => void; onRight: () => void; disabled?: boolean }) {
  const swipe = useHorizontalSwipe({ onSwipeLeft: onLeft, onSwipeRight: onRight, disabled });
  return <div data-testid="surface" {...swipe}>Surface</div>;
}

describe('interaction utilities', () => {
  it('detects IME composition and editable targets accurately', () => {
    expect(isImeComposing({ isComposing: true, keyCode: 65 } as KeyboardEvent)).toBe(true);
    expect(isImeComposing({ isComposing: false, keyCode: 229 } as KeyboardEvent)).toBe(true);
    expect(isImeComposing({ isComposing: false, keyCode: 32 } as KeyboardEvent)).toBe(false);

    const textInput = document.createElement('input');
    textInput.type = 'text';
    const radioInput = document.createElement('input');
    radioInput.type = 'radio';
    const textarea = document.createElement('textarea');
    const button = document.createElement('button');
    const div = document.createElement('div');

    expect(isTextEntryTarget(textInput)).toBe(true);
    expect(isTextEntryTarget(textarea)).toBe(true);
    expect(isTextEntryTarget(radioInput)).toBe(false);
    expect(isTextEntryTarget(button)).toBe(false);
    expect(isTextEntryTarget(div)).toBe(false);

    expect(isArrowCapturableTarget(radioInput)).toBe(true);
    expect(isArrowCapturableTarget(button)).toBe(false);
    expect(isInteractiveControlTarget(button)).toBe(true);
    expect(isInteractiveControlTarget(div)).toBe(false);
  });

  it('recognizes horizontal swipes while ignoring short or vertical scrolling touches', () => {
    const onLeft = vi.fn();
    const onRight = vi.fn();
    render(<SwipeHarness onLeft={onLeft} onRight={onRight} />);
    const surface = screen.getByTestId('surface');

    // Horizontal swipe left -> next
    fireEvent.touchStart(surface, { touches: [{ clientX: 240, clientY: 200 }] });
    fireEvent.touchEnd(surface, { changedTouches: [{ clientX: 150, clientY: 210 }] });
    expect(onLeft).toHaveBeenCalledTimes(1);

    // Horizontal swipe right -> previous
    fireEvent.touchStart(surface, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(surface, { changedTouches: [{ clientX: 220, clientY: 205 }] });
    expect(onRight).toHaveBeenCalledTimes(1);

    // Vertical scroll -> ignored
    fireEvent.touchStart(surface, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(surface, { changedTouches: [{ clientX: 130, clientY: 260 }] });
    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onRight).toHaveBeenCalledTimes(1);
  });
});
