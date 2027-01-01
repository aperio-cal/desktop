import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorMessage, type LibraryRow } from '@aperio/shared';

import { useAnnouncer } from '../a11y/announcerContext';
import { FocusableNote } from '../a11y/FocusableNote';
import { about, libraryLicence, openExternalUrl } from '../api/client';

import { ReadOnlyText } from './ReadOnlyText';
import { SettingsSelectorDetail } from './SettingsSelectorDetail';

const WEBSITE = 'https://aperiocal.app';
const SOURCE_CODE = 'https://github.com/aperio-cal';

interface Library extends LibraryRow {
  /** Its place in the list. */
  at: number;
}

const libraryId = (library: Library) => String(library.at);

/** Settings → Über Aperio: its version and licence, and those of the libraries in it. */
export function AboutPanel() {
  const { t } = useTranslation();
  const openPage = useOpenPage();
  const [shown, setShown] = useState<Awaited<ReturnType<typeof about>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    about()
      .then((told) => {
        if (!left) setShown(told);
      })
      .catch((err: unknown) => {
        if (!left) setError(errorMessage(err));
      });
    return () => {
      left = true;
    };
  }, []);

  const libraries = (shown?.libraries ?? []).map((row, at) => ({ ...row, at }));
  return (
    <div className="settings-panel general-panel">
      <h3>{t('dialogs.settings.tabs.about')}</h3>
      {shown && (
        <FocusableNote>
          {t('dialogs.settings.about.version', { version: shown.version, core: shown.core })}
        </FocusableNote>
      )}
      <FocusableNote>{t('dialogs.settings.about.licence')}</FocusableNote>
      <button type="button" className="form__action" onClick={() => openPage(WEBSITE)}>
        {t('dialogs.settings.about.website')}
      </button>
      <button type="button" className="form__action" onClick={() => openPage(SOURCE_CODE)}>
        {t('dialogs.settings.about.sourceCode')}
      </button>

      <h4>{t('dialogs.settings.about.libraries')}</h4>
      <FocusableNote className="form__hint">
        {t('dialogs.settings.about.librariesHint')}
      </FocusableNote>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      {libraries.length > 0 && (
        <SettingsSelectorDetail<Library>
          groups={[{ id: 'libraries', label: '', items: libraries }]}
          getItemId={libraryId}
          getItemName={(library) => library.title}
          getItemSummary={(library) => library.licence}
          getItemBadge={(library) => library.licence}
          selectorLabel={t('dialogs.settings.about.libraries')}
          optionLabel={({ name, summary }) =>
            t('dialogs.settings.about.library', { title: name, licence: summary })
          }
          detailHeading={({ name }) => t('dialogs.settings.about.licenceOf', { title: name })}
          detailHeadingLevel={4}
          renderDetail={(library) => <LibraryDetail library={library} />}
        />
      )}
    </div>
  );
}

/** What the chosen library comes with. Mounted anew for each. */
function LibraryDetail({ library }: { library: Library }) {
  const { t } = useTranslation();
  const openPage = useOpenPage();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { at, licence, source, title } = library;

  useEffect(() => {
    let left = false;
    libraryLicence(at)
      .then((told) => {
        if (!left) setText(told ?? '');
      })
      .catch((err: unknown) => {
        if (!left) setError(errorMessage(err));
      });
    return () => {
      left = true;
    };
  }, [at]);

  return (
    <div className="form">
      {error ? (
        <p className="form__error" role="alert">
          {error}
        </p>
      ) : (
        <ReadOnlyText label={licence} value={text} />
      )}
      {source && (
        <button type="button" className="form__action" onClick={() => openPage(source)}>
          {t('dialogs.settings.about.sourceOf', { title })}
        </button>
      )}
    </div>
  );
}

/** Opens a page in the browser, and says so where that fails. */
function useOpenPage() {
  const { t } = useTranslation();
  const announce = useAnnouncer();
  return (url: string) => {
    openExternalUrl(url).catch((err: unknown) => {
      announce(t('descriptionLinks.openFailed', { message: errorMessage(err) }));
    });
  };
}
