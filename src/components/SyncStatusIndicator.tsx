import { useTranslation } from 'react-i18next';
import { say, type SyncTone } from '@aperio/shared';

import { useDialogState } from '../state/dialogStateContext';
import { useSyncNews, useSyncStanding } from '../state/useSync';

/** For the eye alone; the label says it to everybody. */
const GLYPHS: Record<SyncTone, string> = {
  schema_too_old: '⬆',
  conflict: '⚠',
  error: '✗',
  uploading: '↑',
  synced: '✓',
  off: '◌',
};

/**
 * The badge in the status bar that says how the sync stands (DESIGN.md §19.9). Pressed, it
 * leads to what can be done about it: the notice of the update, what the sync waits for, the
 * conflicts, or the sync settings.
 */
export function SyncStatusIndicator() {
  const { t, i18n } = useTranslation();
  const { openSettings, openSyncConflicts, openSyncQuestion, openSyncSchemaTooOld } =
    useDialogState();
  useSyncNews();
  const standing = useSyncStanding();
  const tone = standing?.tone ?? 'off';
  const label = standing ? say(standing.label, t, i18n.language) : t('syncStatus.off');

  const outdated = standing?.outdated;
  const [leadsTo, open] = (() => {
    if (outdated) return ['syncStatus.openUpdateRequired', () => openSyncSchemaTooOld(outdated)];
    if (standing?.question) return ['syncStatus.openQuestion', openSyncQuestion];
    if (tone === 'conflict') return ['syncStatus.openConflicts', openSyncConflicts];
    return ['syncStatus.openSettings', () => openSettings('sync')];
  })() as [string, () => void];

  return (
    <button
      type="button"
      className={`sync-status sync-status--${tone}`}
      data-tone={tone}
      onClick={() => open()}
      aria-label={`${t('syncStatus.label')}: ${label}. ${t(leadsTo)}.`}
      title={label}
    >
      <span aria-hidden="true" className="sync-status__glyph">
        {GLYPHS[tone]}
      </span>
      <span className="sync-status__label">{label}</span>
    </button>
  );
}
