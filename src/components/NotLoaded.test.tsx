import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Message } from '@aperio/shared';

import { NotLoaded } from './NotLoaded';

const { announced, announce } = vi.hoisted(() => {
  const announced: string[] = [];
  return { announced, announce: (message: string) => announced.push(message) };
});
vi.mock('../a11y/announcerContext', () => ({ useAnnouncer: () => announce }));

const unread = (count: number): Message => [
  { key: 'views.notLoaded', slots: { count, name: 'Arbeit' } },
];
const WORK = '„Arbeit“ ist für diesen Zeitraum noch nicht geladen.';
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  announced.length = 0;
});
afterEach(() => void vi.useRealTimers());

it('says nothing of what is read within a moment', () => {
  const { rerender, container } = render(<NotLoaded unread={unread(1)} />);
  wait(900);
  rerender(<NotLoaded unread={null} />);
  wait(5000);
  expect(container).toBeEmptyDOMElement();
  expect(announced).toEqual([]);
});

it('names what stays away, and says it once while the others arrive', () => {
  const { rerender, container } = render(<NotLoaded unread={unread(2)} />);
  wait(1000);
  const two = '2 Kalender sind für diesen Zeitraum noch nicht geladen.';
  expect(screen.getByText(two)).toBeVisible();
  rerender(<NotLoaded unread={unread(1)} />);
  expect(screen.getByText(WORK)).toBeVisible();
  expect(announced).toEqual([two]);
  rerender(<NotLoaded unread={null} />);
  expect(container).toBeEmptyDOMElement();
});

it('does not say the same again where other calendars are shown', () => {
  const { rerender } = render(<NotLoaded unread={unread(1)} />);
  wait(1000);
  for (const next of [unread(1), unread(2)]) {
    rerender(<NotLoaded unread={null} />);
    rerender(<NotLoaded unread={next} />);
    wait(1000);
  }
  expect(screen.getByText(/2 Kalender/)).toBeVisible();
  expect(announced).toEqual([WORK, expect.stringContaining('2 Kalender')]);
});
