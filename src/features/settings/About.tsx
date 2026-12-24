/** About (docs/design/desktop-ui/settings-and-about.md): what the app is, its version and update, who made it, its keys. */
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { AppInfo } from '../../api/types';
import { Button } from '../../components/Button';
import { Switch } from '../../components/Switch';
import { THEMES } from '../../domain/themes';
import { formatNumber, LOCALES, t } from '../../i18n';
import { saveSettings, settings, theme } from '../../state/settings';
import { toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';
import { ShortcutList } from '../inventory/SmallDialogs';
import { AUTHOR_URL, GUIDE_URL, openUrl, PROJECT_URL } from '../shell/commands';
import { Logo } from '../shell/Logo';
import { appVersion } from '../shell/StatusBar';
import { UpdatePanel } from '../shell/UpdatePanel';

const CREDITS = [...new Set(THEMES.flatMap((x) => (x.credit ? [x.credit] : [])))].sort();

export function About() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { api.appInfo().then(setInfo, () => {}); }, []);
  const link = (label: string, url: string) => <Button onClick={() => openUrl(url)} title={url}>{label}</Button>;
  return (
    <div class="about">
      <div class="about-id">
        <span class="about-logo"><Logo /></span>
        <div>
          <p class="about-name">{t('app.name')}</p>
          <p class="muted">{t('about.version', { version: appVersion.value || '-' })}</p>
        </div>
      </div>
      <UpdatePanel />
      <Switch label={t('settings.updates.auto')} checked={settings.value?.update_check ?? true} hint={t('settings.updates.hint')}
        onChange={(on) => void saveSettings({ update_check: on }).catch((e: unknown) => toast(errorMessage(e), { tone: 'warn' }))} />
      <p>{t('about.what')}</p>
      <div>
        <p><strong>{t('about.madeBy')}</strong></p>
        <div class="inline-actions">
          {link('github.com/bugragungoz', AUTHOR_URL)}
          {link(t('about.github'), PROJECT_URL)}
          {link(t('menu.guide'), GUIDE_URL)}
          {link(t('settings.about.translate'), `${PROJECT_URL}/blob/master/CONTRIBUTING.md#translations`)}
        </div>
      </div>
      <div class="settings-group">
        <h3>{t('shortcuts.title')}</h3>
        <ShortcutList most />
      </div>
      <details>
        <summary>{t('about.details')}</summary>
        <dl class="kv-list">
          <div class="kv"><dt>{t('settings.about.data')}</dt><dd class="mono">{info?.data_dir ?? '-'}</dd></div>
          <div class="kv"><dt>{t('settings.about.schema')}</dt><dd class="num">{info ? formatNumber(info.schema_version) : '-'}</dd></div>
          <div class="kv"><dt>{t('settings.about.library')}</dt><dd>{t(info?.library_available ? 'settings.about.libraryOn' : 'settings.about.libraryOff')}</dd></div>
          <div class="kv"><dt>{t('settings.about.languages')}</dt><dd>{LOCALES.map((l) => `${l.nativeName}${l.reviewed ? '' : ` (${t('settings.language.unreviewed')})`}`).join(', ')}</dd></div>
        </dl>
      </details>
      <details>
        <summary>{t('about.themes')}</summary>
        <ul class="about-credits" lang="tr">{CREDITS.map((c) => <li key={c}>{c}</li>)}</ul>
      </details>
      <p class="muted">
        {theme.value.credit ? `${t('settings.theme.label')}: ${theme.value.credit} ` : ''}
        {t('about.madeWith')}
      </p>
    </div>
  );
}
