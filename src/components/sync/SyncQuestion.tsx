import { useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { askedBetween, say, type Message, type SyncQuestion as Question } from '@aperio/shared';

import { useAnnouncer } from '../../a11y/announcerContext';
import { FocusableNote } from '../../a11y/FocusableNote';
import { useQuestions } from '../../state/useQuestions';
import { useSyncActions } from '../../state/useSyncActions';

/**
 * What the sync waits for, with the one way on (`SyncStanding.question`): the stand of the
 * others after a long time away, the passphrase of a dataset another device encrypted, one
 * it decrypted, or a dataset begun anew. The core words and does all of it; under what
 * title it stands is the surface's.
 */
export function SyncQuestion({
  question,
  onAnswered,
  onBusy,
  textRef,
  children,
}: {
  question: Question;
  /** It is done, and said. */
  onAnswered: () => void;
  onBusy?: (is: boolean) => void;
  textRef?: RefObject<HTMLParagraphElement>;
  /** What stands beside the button. */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const announce = useAnnouncer();
  const actions = useSyncActions();
  const { begin, questionDialog } = useQuestions();
  const words = (message: Message) => say(message, t, i18n.language);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const works = (is: boolean) => {
    setBusy(is);
    onBusy?.(is);
  };
  const answer = async () => {
    const asker = busy ? null : begin();
    if (asker === null) return;
    setRefusal(null);
    works(true);
    const told = await actions.answer(question.about, passphrase, askedBetween(asker, works));
    works(false);
    if (told === null) return;
    const failed = told.stands === 'nothing';
    announce(told.said, failed ? 'assertive' : 'polite');
    if (failed) setRefusal(told.said);
    else onAnswered();
  };

  return (
    <>
      <FocusableNote ref={textRef}>{words(question.text)}</FocusableNote>
      {question.passphrase && (
        <div className="sync-panel__field">
          <label>
            {words(question.passphrase)}
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="current-password"
            />
          </label>
        </div>
      )}
      {refusal && (
        <FocusableNote className="sync-panel__error form__error">{refusal}</FocusableNote>
      )}
      <div className="sync-panel__actions">
        {/* Not `disabled`, which would drop the focus while it works. */}
        <button
          type="button"
          aria-disabled={busy}
          aria-busy={busy}
          onClick={() => void answer()}
        >
          {words(busy ? question.busy_label : question.yes)}
        </button>
        {children}
      </div>
      {questionDialog}
    </>
  );
}
