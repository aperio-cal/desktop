import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DEFAULT_TASK_CAPABILITIES } from '@aperio/shared/testing/capabilities';
import { aTask } from '@aperio/shared/testing/items';

import type { TaskList } from '../api/types';
import { storedSettings } from '../testing/settings';
import { TaskDialog } from './TaskDialog';

const invokeMock = vi.hoisted(() => vi.fn<[string, unknown?], Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: () => Promise.resolve(() => {}),
  emit: () => Promise.resolve(),
}));

const LIST = {
  id: 'L1',
  name: 'Haushalt',
  read_only: false,
  task_capabilities: DEFAULT_TASK_CAPABILITIES,
} as unknown as TaskList;
const STORE = { taskLists: [LIST], selectedTaskListIds: new Set(['L1']), colorLabels: [] };
const SHOWN = { tasks: [] };

vi.mock('../state/calendarStoreContext', () => ({ useCalendarStore: () => STORE }));
vi.mock('../state/dialogStateContext', () => ({
  useDialogState: () => ({ invalidateData: () => {} }),
}));
vi.mock('../a11y/announcerContext', () => ({ useAnnouncer: () => () => {} }));
vi.mock('../state/useTasks', () => ({ useTasks: () => SHOWN }));
vi.mock('../state/useTaskStatusToggle', () => ({
  useTaskStatusActions: () => ({ toggle: () => {}, set: () => {} }),
}));
vi.mock('../state/useTaskPriority', () => ({ useTaskPriorityAction: () => () => {} }));

beforeEach(() => storedSettings({ cascadeEnabled: false, autoDate: false, autoSelfAssign: false }));
beforeEach(() => {
  invokeMock.mockImplementation(async (command) => (command === 'task_current_user' ? null : []));
});
afterEach(() => {
  document.body.innerHTML = '';
  invokeMock.mockReset();
});

/** The rule is changed at the provider, so there is nothing to choose here. */
it('shows a repeat Aperio cannot read as a text to read', async () => {
  const task = aTask({
    list_id: 'L1',
    scheduled_date: '2026-12-14',
    unread_repeat: { as: 'said', text: 'every 3 workdays' },
  });
  render(
    <div id="app-root">
      <TaskDialog isOpen onClose={() => {}} task={task} />
    </div>,
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const field = screen.getByRole('textbox', { name: 'Wiederholung' }) as HTMLTextAreaElement;
  expect(field.getAttribute('aria-readonly')).toBe('true');
  expect(field.value).toContain('every 3 workdays');
  expect(screen.queryByRole('combobox', { name: /wiederhol/i })).toBeNull();
});
