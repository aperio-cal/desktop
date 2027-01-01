import { useCallback, useContext } from 'react';

import type { Stands } from '@aperio/shared';

import { useAnnouncer } from '../a11y/announcerContext';
import { ToastContext } from './toastContext';

/**
 * Says what became of something, for a surface that has no place of its own for it: a drag, a
 * key, a menu. It is announced, and where not all of it stands it is also there to read until
 * it is closed: whoever hears no announcement would see nothing happen.
 */
export function useTellOutcome(): (said: string, stands: Stands) => void {
  const announce = useAnnouncer();
  const toasts = useContext(ToastContext);
  return useCallback(
    (said, stands) => {
      if (said === '') return;
      announce(said);
      if (stands !== 'whole') {
        toasts?.showToast({ message: said, announced: true, durationMs: 0 });
      }
    },
    [announce, toasts],
  );
}
