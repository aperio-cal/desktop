import { act, fireEvent, render, screen } from '@testing-library/react';
import { memo } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { coreRule, installHost, readSettings, type Settings } from '@aperio/shared';

import { hostThat } from '@aperio/shared/testing/host';
import { GeneralPanel } from '../components/GeneralPanel';
import { useDateWords } from './dateWords';
import { useChosenLanguage } from './useChosenLanguage';

/** The form dates are written in, chosen in the settings and seen everywhere at once. */

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (cmd: string) => Promise.resolve(cmd === 'get_user_pref' ? null : false),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock('../a11y/announcerContext', () => ({ useAnnouncer: () => () => {} }));
vi.mock('../components/NotificationShortcutSection', () => ({
  NotificationShortcutSection: () => null,
}));

beforeEach(async () => {
  let stored: Settings = { ...coreRule('unset_settings'), language: 'de' };
  installHost(
    hostThat({
      settings: () => stored,
      get_user_pref: () => null,
      set_setting: ({ change }) => {
        stored = coreRule('settings_with', stored, change);
        return { settings: stored, besides: [] };
      },
    }),
  );
  await act(readSettings);
});

/** Nothing but its dates would draw it again. */
const Somewhere = memo(function Somewhere() {
  const at = new Date(2026, 11, 31);
  return <p data-testid="day">{useDateWords().fullDay(at)}</p>;
});

function App() {
  useChosenLanguage();
  return (
    <>
      <GeneralPanel />
      <Somewhere />
    </>
  );
}

it('is written anew wherever a date stands', async () => {
  render(<App />);
  const day = () => screen.getByTestId('day').textContent;
  const choose = async (format: string) => {
    const field = screen.getByRole('combobox', { name: 'Datumsformat' });
    expect(field).toHaveAccessibleDescription(/richten sich nach deinem System/);
    fireEvent.change(field, { target: { value: format } });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  };
  expect(day()).toBe('Donnerstag, 31. Dezember 2026');
  await choose('yearFirst');
  expect(day()).toBe('Donnerstag, 2026-12-31');
  await choose('language');
  expect(day()).toBe('Donnerstag, 31. Dezember 2026');
});
