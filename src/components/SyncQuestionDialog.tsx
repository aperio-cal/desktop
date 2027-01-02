import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { say } from '@aperio/shared';

import { useSyncStanding } from '../state/useSync';
import { Modal } from './Modal';
import { SyncQuestion } from './sync/SyncQuestion';

/**
 * What the sync waits for, as a dialog of its own. It opens once by itself, and from the
 * badge in the status bar; whoever closes it finds it again there and in the sync settings.
 */
export function SyncQuestionDialog({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const standing = useSyncStanding();
  const asked = standing?.question ?? null;
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  // It is over before the answer to it has come back: what was asked stays until then.
  const last = useRef(asked);
  if (asked !== null) last.current = asked;
  const question = busy ? last.current : asked;

  // Once: it is answered and over at the same time, and a second one would close what is
  // under it.
  const closed = useRef(false);
  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  }, [onClose]);
  // Another way led on, in the settings or on another device. A standing not read yet says
  // nothing about that.
  const isOver = standing !== null && question === null;
  useEffect(() => {
    if (isOver) close();
  }, [isOver, close]);
  // What is asked next takes the place of the last, and the focus went with that.
  const about = question?.about;
  const wasAbout = useRef(about);
  useEffect(() => {
    if (about === wasAbout.current) return;
    wasAbout.current = about;
    textRef.current?.focus();
  }, [about]);
  if (question === null) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={say(question.title, t, i18n.language)}
      className="sync-question"
      dismissOnBackdrop={false}
      // What it is about first, before the field or the button.
      initialFocusRef={textRef}
    >
      <SyncQuestion
        // A passphrase typed for one is none for the next.
        key={question.about}
        question={question}
        textRef={textRef}
        onBusy={setBusy}
        onAnswered={close}
      >
        <button type="button" onClick={close}>
          {t('syncQuestion.later')}
        </button>
      </SyncQuestion>
    </Modal>
  );
}
