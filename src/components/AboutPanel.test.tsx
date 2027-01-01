import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const opened = vi.hoisted(() => [] as unknown[]);
const fails = vi.hoisted(() => ({ call: '' }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn((cmd: string, args?: Record<string, unknown>) => {
    if (cmd === fails.call) return Promise.reject({ code: 'internal', message: 'no answer' });
    switch (cmd) {
      case 'about':
        return Promise.resolve({
          core: '0.3.0',
          libraries: [
            { title: 'serde 1.0.0', licence: 'MIT OR Apache-2.0', source: 'https://serde.rs' },
            { title: 'tzdata', licence: 'Public domain', source: null },
          ],
        });
      case 'library_licence':
        return Promise.resolve(args?.at === 0 ? 'Permission is granted' : 'No rights reserved');
      case 'open_external_url':
        opened.push(args?.url);
        return Promise.reject({ code: 'internal', message: 'no browser' });
      default:
        return Promise.resolve(null);
    }
  }),
}));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0.4.0') }));
const announced = vi.hoisted(() => [] as string[]);
vi.mock('../a11y/announcerContext', () => ({
  useAnnouncer: () => (text: string) => announced.push(text),
}));

import { AboutPanel } from './AboutPanel';

beforeEach(() => {
  fails.call = '';
  opened.length = 0;
  announced.length = 0;
});

describe('Settings → Über Aperio', () => {
  it('names the versions and shows the licence of the chosen library', async () => {
    render(<AboutPanel />);
    expect(await screen.findByText(/0\.4\.0.*0\.3\.0/)).toBeInTheDocument();
    const list = screen.getByRole('listbox');
    expect(list).toHaveAccessibleName();
    expect(await screen.findByRole('option', { selected: true })).toHaveAccessibleName(
      /serde 1\.0\.0.*MIT OR Apache-2\.0/,
    );
    const text = () => screen.getByRole('textbox');
    await waitFor(() => expect(text()).toHaveValue('Permission is granted'));
    expect(text()).toHaveAccessibleName('MIT OR Apache-2.0');
    fireEvent.keyDown(list, { key: 't' });
    await waitFor(() => expect(text()).toHaveValue('No rights reserved'));
    expect(screen.queryByRole('button', { name: /tzdata/ })).toBeNull();
  });

  it('opens the page of a library, and says so where that fails', async () => {
    render(<AboutPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /serde/ }));
    expect(opened).toEqual(['https://serde.rs']);
    await waitFor(() => expect(announced).toHaveLength(1));
    expect(announced[0]).toContain('no browser');
  });

  it.each(['about', 'library_licence'])('says so where %s fails', async (call) => {
    fails.call = call;
    render(<AboutPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('no answer');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
