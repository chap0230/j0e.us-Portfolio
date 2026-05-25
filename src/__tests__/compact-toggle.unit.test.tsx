// @vitest-environment happy-dom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  CompactToggle,
  useCompactMode,
} from '../../components/compact-toggle';

// happy-dom v20 under vitest 1.6 doesn't reliably expose `localStorage` on
// `window` (see theme.property.test.ts for the same workaround).  Install a
// tiny in-memory shim so the hook's persistence path runs end-to-end.
function makeLocalStorageShim(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

beforeAll(() => {
  if (typeof window !== 'undefined' && !window.localStorage) {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: makeLocalStorageShim(),
    });
  }
});

beforeEach(() => {
  window.localStorage.clear();
});

/**
 * Tiny harness component that wires the hook + button so we can exercise
 * the public surface area exactly as a section would.
 */
function Harness({ sectionId }: { sectionId: string }): JSX.Element {
  const [compact, setCompact] = useCompactMode(sectionId);
  return (
    <div>
      <CompactToggle
        compact={compact}
        onToggle={setCompact}
        sectionLabel="things"
      />
      <span data-testid="state">{compact ? 'compact' : 'expanded'}</span>
    </div>
  );
}

describe('useCompactMode + CompactToggle', () => {
  it('defaults to expanded when no preference is stored', () => {
    render(<Harness sectionId="example" />);
    expect(screen.getByTestId('state').textContent).toBe('expanded');
  });

  it('toggles state on click and persists the new value', () => {
    render(<Harness sectionId="speaking" />);
    const button = screen.getByRole('button', { name: /show compact things/i });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);

    expect(screen.getByTestId('state').textContent).toBe('compact');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('site.compact.speaking')).toBe('1');
  });

  it('hydrates from localStorage on mount', () => {
    window.localStorage.setItem('site.compact.writing', '1');
    render(<Harness sectionId="writing" />);
    // The effect runs after first paint, so wait one tick.
    expect(screen.getByTestId('state').textContent).toBe('compact');
  });

  it('writes "0" when toggled back off', () => {
    window.localStorage.setItem('site.compact.ai', '1');
    render(<Harness sectionId="ai" />);
    expect(screen.getByTestId('state').textContent).toBe('compact');

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByTestId('state').textContent).toBe('expanded');
    expect(window.localStorage.getItem('site.compact.ai')).toBe('0');
  });

  it('survives localStorage throwing (e.g. Safari private mode)', () => {
    // Simulate a localStorage that throws on access. The component must
    // still render and respond to clicks; preference just won't persist.
    const original = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('localStorage disabled');
      },
    });

    try {
      render(<Harness sectionId="boom" />);
      expect(screen.getByTestId('state').textContent).toBe('expanded');
      fireEvent.click(screen.getByRole('button'));
      expect(screen.getByTestId('state').textContent).toBe('compact');
    } finally {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: original,
      });
    }
  });
});

