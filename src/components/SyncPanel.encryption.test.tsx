import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { hostTold, say, type SyncStanding } from '@aperio/shared';

import { AnnouncerProvider } from '../a11y/Announcer';
import i18n from '../i18n';
import { outcome } from '@aperio/shared/testing/accounts';
import { asks } from '@aperio/shared/testing/removals';
import { aPage, chosen, someDevices } from '@aperio/shared/testing/syncPage';
import { askedAbout, aStanding, newsOf } from '@aperio/shared/testing/syncStanding';
import { SyncPanel } from './SyncPanel';

/**
 * Switching the encryption swaps the section it was switched in, and it may
 * wait for a round for minutes. The button pressed keeps the focus until then,
 * nothing else can be changed meanwhile, and where the section goes the focus
 * lands on the line that says how it is now, not on the page's body, where a
 * screen reader has nothing to read.
 */

const status = () => h.asked ?? aStanding({ e2e_enabled: h.encrypted });

const h = vi.hoisted(() => ({
  encrypted: false,
  asked: null as null | SyncStanding,
  answer: null as null | ((command: string, taken: unknown) => unknown),
  done: null as null | (() => void),
  refused: null as null | (() => void),
  compactions: 0,
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, taken: unknown) => h.answer?.(command, taken) ?? null,
}));

/** Asks first, as the host does. */
const askedFirst = (taken: unknown, then: () => unknown) => {
  const { answers } = (taken as { said: { answers: Record<string, string> } }).said;
  if ('sure' in answers) return then();
  const question = asks('sure', 'Wirklich?', { yes: 'Ja, umstellen' });
  return { ...question, then: { in_steps: false } };
};

function answer(command: string, taken: unknown): unknown {
  switch (command) {
    case 'get_sync_status':
      return status();
    case 'sync_page':
      return aPage([], { current: 'acc-nc' });
    case 'sync_devices':
      return someDevices();
    case 'sync_log':
      return [];
    case 'enable_sync_encryption':
      return askedFirst(
        taken,
        () =>
          new Promise((resolve) => {
            h.done = () => {
              h.encrypted = true;
              resolve({ step: 'done', ...outcome('Verschlüsselt.') });
              hostTold({ kind: 'sync_status', of: newsOf(status()) });
            };
            h.refused = () =>
              resolve({ step: 'done', ...outcome('Netzwerkfehler.', 'nothing') });
          }),
      );
    case 'disable_sync_encryption':
      // Everything is written over but `meta.json`: nothing encrypts here any more, and the
      // switch failed.
      return askedFirst(taken, () => {
        h.encrypted = false;
        return { step: 'done', ...outcome('Netzwerkfehler.', 'nothing') };
      });
    case 'answer_sync_question':
      h.asked = null;
      hostTold({ kind: 'sync_status', of: newsOf(status()) });
      return chosen('Es geht weiter.');
    case 'compact_now':
      h.compactions += 1;
      return outcome('Kompaktiert.');
    default:
      return null;
  }
}

vi.mock('../state/dialogStateContext', () => ({
  useDialogState: () => ({
    mode: { kind: 'settings' },
    dataVersion: 0,
    openAccounts: () => {},
    openSyncConflicts: () => {},
    openSyncSchemaTooOld: () => {},
  }),
}));
vi.mock('../state/settingsNavContext', () => ({ useSettingsNav: () => null }));

const button = (name: string) => screen.getByRole('button', { name });
/** Two frames, in which a dialog that closed gives the focus back. */
const settles = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

/** Presses the button and says yes to the question. */
async function presses(fieldName: string, buttonName: string) {
  render(
    <AnnouncerProvider>
      <SyncPanel />
    </AnnouncerProvider>,
  );
  const field = await screen.findByLabelText(fieldName);
  fireEvent.change(field, { target: { value: 'correct horse' } });
  const press = button(buttonName);
  act(() => press.focus());
  fireEvent.click(press);
  const question = await screen.findByRole('dialog');
  fireEvent.click(within(question).getByRole('button', { name: 'Ja, umstellen' }));
  await settles();
  return press;
}

const enabling = () => presses('Neue Passphrase', 'Verschlüsselung aktivieren');

describe('switching the encryption', () => {
  beforeEach(() => {
    h.encrypted = false;
    h.asked = null;
    h.compactions = 0;
    h.answer = answer;
  });

  it('keeps the focus while it runs, and lets nothing else change meanwhile', async () => {
    const pressed = await enabling();
    expect(document.activeElement).toBe(pressed);
    const compact = button('Jetzt kompaktieren');
    expect(compact.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(compact);
    expect(h.compactions).toBe(0);

    await act(async () => h.refused?.());
    await settles();
    expect(document.activeElement).toBe(pressed);
    expect(document.querySelector('.sync-panel__error')?.textContent).toBe('Netzwerkfehler.');
    fireEvent.click(compact);
    expect(h.compactions).toBe(1);
    await settles();
  });

  it('keeps what is typed for it while something else goes through', async () => {
    render(
      <AnnouncerProvider>
        <SyncPanel />
      </AnnouncerProvider>,
    );
    const field = (await screen.findByLabelText('Neue Passphrase')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'correct horse' } });
    fireEvent.click(button('Jetzt kompaktieren'));
    await settles();
    expect(h.compactions).toBe(1);
    expect(document.querySelector('.sync-panel__error')).toBeNull();
    expect(field.value).toBe('correct horse');
  });

  it('is not offered before what the sync waits for is answered', async () => {
    h.asked = askedAbout('plain_text');
    render(
      <AnnouncerProvider>
        <SyncPanel />
      </AnnouncerProvider>,
    );
    await screen.findByRole('heading', { name: 'Die Frage' });
    await settles();
    expect(screen.queryByLabelText('Neue Passphrase')).toBeNull();
    const yes = button('Weiter');
    act(() => yes.focus());
    fireEvent.click(yes);
    await settles();
    expect(yes.isConnected).toBe(false);
    expect(document.activeElement?.textContent).toBe('Noch kein Sync-Adapter eingerichtet.');
    expect(screen.getByLabelText('Neue Passphrase')).toBeTruthy();
  });

  it('leaves the focus on what the sync waits for where that comes up in its place', async () => {
    render(
      <AnnouncerProvider>
        <SyncPanel />
      </AnnouncerProvider>,
    );
    const field = await screen.findByLabelText('Neue Passphrase');
    const elsewhere = button('Jetzt kompaktieren');
    const waits = async (asked: SyncStanding | null) => {
      h.asked = asked;
      await act(async () => hostTold({ kind: 'sync_status', of: newsOf(status()) }));
      await settles();
    };
    act(() => field.focus());
    const asked = askedAbout('plain_text');
    await waits(asked);
    expect(field.isConnected).toBe(false);
    const text = say(asked.question!.text, i18n.t.bind(i18n), 'de');
    expect(document.activeElement?.textContent).toBe(text);

    await waits(null);
    act(() => elsewhere.focus());
    await waits(asked);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('lands on the line that says how it is now', async () => {
    const pressed = await enabling();
    await act(async () => h.done?.());
    await settles();
    expect(pressed.isConnected).toBe(false);
    expect(document.activeElement?.textContent).toBe(i18n.t('dialogs.settings.sync.e2eActive'));
  });

  it('keeps the error of a switch-off whose section is gone', async () => {
    h.encrypted = true;
    const pressed = await presses(
      i18n.t('dialogs.settings.sync.passphraseChangeOld'),
      i18n.t('dialogs.settings.sync.disableE2eAction'),
    );
    await act(async () => hostTold({ kind: 'sync_status', of: newsOf(status()) }));
    await settles();
    expect(pressed.isConnected).toBe(false);
    expect(document.activeElement?.textContent).toBe(i18n.t('dialogs.settings.sync.e2eInactive'));
    expect(document.querySelector('.sync-panel__error')?.textContent).toBe('Netzwerkfehler.');
  });
});
