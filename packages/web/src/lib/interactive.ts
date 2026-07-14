import type { KeyboardEvent } from 'react';

// Keyboard support for clickable cards/nodes: Enter/Space activate, but only
// when the card itself has focus — inner buttons keep their own behavior.
export function pressable(onActivate: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (event: KeyboardEvent<HTMLElement | SVGElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      onActivate();
    }
  };
}
