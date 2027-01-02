import { useEffect } from 'react';
import { settingsSettled, type DateFormat } from '@aperio/shared';

import i18n, { detectSystemLanguage } from '../i18n';
import { useSettings } from '../state/useSettings';

/** How the dates on screen are written. */
let written: DateFormat = 'language';

/** Speak the language you chose, and write dates as you chose. The window starts in the
 *  system's, and what is said early waits here until the choice is read. */
export async function speakChosenLanguage(): Promise<void> {
  const { language, dateFormat } = await settingsSettled();
  const chosen = language === 'system' ? detectSystemLanguage() : language;
  if (i18n.language === chosen && written === dateFormat) return;
  written = dateFormat;
  // The same language again draws anew whatever has words in it.
  await i18n.changeLanguage(chosen);
}

/** Speak it from the start on, and another as soon as you choose it, here or on another
 *  device. */
export function useChosenLanguage(): void {
  const { language, dateFormat } = useSettings();
  useEffect(() => {
    void speakChosenLanguage();
  }, [language, dateFormat]);
}
