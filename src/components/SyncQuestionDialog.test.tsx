import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { hostTold, say, type SyncStanding } from '@aperio/shared';
import { asks } from '@aperio/shared/testing/removals';
import { chosen, notChosen } from '@aperio/shared/testing/syncPage';
import { askedAbout, aStanding, newsOf } from '@aperio/shared/testing/syncStanding';

import i18n from '../i18n';

// What the sync waits for, as a dialog: it is answered there, left for later, or over by
// itself.

const h = vi.hoisted(() => ({
  standing: null as unknown,
  taken: [] as { about: string; passphrase: string }[],
  answer: (_answers: Record<string, string>): unknown => null,
  announce: vi.fn(),
  close: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, taken: never) => {
    if (command === 'get_sync_status') return h.standing;
    const { about, passphrase, said } = taken as {
      about: string;
      passphrase: string;
      said: { answers: Record<string, string> };
    };
    h.taken.push({ about, passphrase });
    return h.answer(said.answers);
  },
}));
vi.mock('../a11y/announcerContext', () => ({ useAnnouncer: () => h.announce }));

import { SyncQuestionDialog } from './SyncQuestionDialog';

const shown = async (standing: SyncStanding) => {
  h.standing = standing;
  render(<SyncQuestionDialog isOpen onClose={h.close} />);
  return screen.findByRole('dialog', { name: 'Die Frage' });
};
const t = i18n.t.bind(i18n);
const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })));

beforeEach(() => {
  vi.clearAllMocks();
  h.taken = [];
  h.answer = () => chosen('Es geht weiter.');
});

describe('what the sync waits for', () => {
  it('goes on with the passphrase it asks for', async () => {
    const dialog = await shown(askedAbout('passphrase', 'Passphrase'));
    const field = within(dialog).getByLabelText('Passphrase');
    fireEvent.change(field, { target: { value: 'correct horse' } });
    await press('Weiter');
    expect(h.taken).toEqual([{ about: 'passphrase', passphrase: 'correct horse' }]);
    expect(h.announce).toHaveBeenCalledWith('Es geht weiter.', 'polite');
    expect(h.close).toHaveBeenCalledTimes(1);
  });

  it('stays with what was refused, and with what was typed', async () => {
    h.answer = () => notChosen('Falsche Passphrase.');
    const dialog = await shown(askedAbout('passphrase', 'Passphrase'));
    const field = within(dialog).getByLabelText('Passphrase') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'another' } });
    await press('Weiter');
    expect(within(dialog).getByText('Falsche Passphrase.')).toBeTruthy();
    expect(field.value).toBe('another');
    expect(h.close).not.toHaveBeenCalled();
  });

  it('asks once more where another dataset is joined', async () => {
    h.answer = (answers) =>
      'join' in answers
        ? chosen('Zusammengeführt.')
        : { ...asks('join', 'Zusammenführen?', { yes: 'Ja' }), then: { in_steps: false } };
    const dialog = await shown(askedAbout('joining'));
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await press('Weiter');
    await press('Ja');
    expect(h.taken).toHaveLength(2);
    expect(h.close).toHaveBeenCalledTimes(1);
  });

  it('is left for later', async () => {
    await shown(askedAbout('snapshot'));
    expect(h.close).not.toHaveBeenCalled();
    await press('Später');
    expect(h.close).toHaveBeenCalledTimes(1);
    expect(h.taken).toEqual([]);
  });

  it('reads what is asked next, which took the place of the last', async () => {
    const dialog = await shown(askedAbout('snapshot'));
    within(dialog).getByRole('button', { name: 'Weiter' }).focus();
    const next = askedAbout('joining');
    act(() => hostTold({ kind: 'sync_status', of: newsOf(next) }));
    const text = say(next.question!.text, t, 'de');
    expect(document.activeElement?.textContent).toBe(text);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes once where it is over, also by its own answer', async () => {
    const isOver = () => hostTold({ kind: 'sync_status', of: newsOf(aStanding()) });
    h.answer = () => {
      isOver();
      return chosen('Es geht weiter.');
    };
    await shown(askedAbout('snapshot'));
    await press('Weiter');
    expect(h.close).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
