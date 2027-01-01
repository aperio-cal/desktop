import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { say, type Message } from '@aperio/shared';

import { useAnnouncer } from '../a11y/announcerContext';
import { useDeferredLoading } from '../hooks/useDeferredLoading';

/**
 * Which calendars were never read for the days a view shows (`CalendarView.unread`): an empty
 * day may be none there. Most are read within the second it waits; said once for these days,
 * so give it their start as its `key`.
 */
export function NotLoaded({ unread }: { unread: Message | null }) {
  const { t, i18n } = useTranslation();
  const announce = useAnnouncer();
  const isShown = useDeferredLoading(unread !== null, 1000);
  const text = unread === null ? '' : say(unread, t, i18n.language);
  // Calendar after calendar goes from it: that is to see, and not said each time.
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);
  // Nor again where the calendars shown are others, and the same one is still missing.
  const said = useRef('');
  useEffect(() => {
    if (!isShown || latest.current === '' || latest.current === said.current) return;
    said.current = latest.current;
    announce(latest.current);
  }, [isShown, announce]);
  return isShown && text !== '' ? <p className="view__notice">{text}</p> : null;
}
