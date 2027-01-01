import { useCallback, useRef, type KeyboardEvent } from 'react';

/** How long letters typed one after another belong together. */
const TOGETHER_MS = 700;

/**
 * Jumping to a row by the letters its name begins with. What comes back takes a key, the
 * names of the rows and the place of the current one, and answers the place to go to, or
 * `null` where the key is no letter or no name begins so.
 *
 * One letter goes on to the next row that begins with it, so pressing it again walks through
 * them. Further letters narrow it down and may stay on the current row.
 */
export function useTypeAhead() {
  const typed = useRef({ letters: '', at: 0 });
  return useCallback(
    (e: KeyboardEvent, names: readonly string[], current: number): number | null => {
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || !/\S/.test(e.key)) {
        return null;
      }
      const now = Date.now();
      const before = now - typed.current.at < TOGETHER_MS ? typed.current.letters : '';
      const letters = before + e.key.toLowerCase();
      typed.current = { letters, at: now };
      const first = before === '' ? current + 1 : Math.max(current, 0);
      for (let step = 0; step < names.length; step += 1) {
        const at = (first + step) % names.length;
        if (names[at].toLowerCase().startsWith(letters)) return at;
      }
      return null;
    },
    [],
  );
}
