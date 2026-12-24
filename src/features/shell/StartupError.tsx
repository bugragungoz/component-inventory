import { useState } from 'preact/hooks';
import type { StartupStatus } from '../../api/types';
import { api } from '../../api/commands';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { formatDateTime, has, parseLocalDate, t } from '../../i18n';
import { errorMessage } from '../inventory/labels';

/** The newest few are enough here; all of them are in the folder. */
const BACKUPS_SHOWN = 5;

/**
 * Shown when the database could not be opened. Nothing was changed; the owner gets a way out: try
 * again, look at the files, or go back to a backup (the file that does not open is kept).
 */
export function StartupError({ status: first }: { status: StartupStatus }) {
  const [status, setStatus] = useState(first);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const code = status.error?.code ?? 'startup';
  const newer = code === 'newer_schema';
  const attempt = async (open: () => Promise<StartupStatus>) => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await open();
      if (next.ok) {
        // The window opened without the settings of this database: its title bar and size may be others.
        await api.applyWindowSettings().catch(() => {});
        location.reload();
      } else setStatus(next);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  // A database from a newer version is not damaged: an old backup is no way out there.
  const backups = newer ? [] : (status.backups ?? []).slice(0, BACKUPS_SHOWN);
  return (
    <div class="startup-error" role="alert">
      <div class="startup-error-box">
        <Icon name="alert" size={28} class="tone-warn" />
        <h1>{t('startup.title')}</h1>
        <p>
          <strong>{t('common.errorPrefix')}</strong>{' '}
          {newer ? t('startup.newerSchema') : has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.startup')}
        </p>
        <p class="muted">{t('startup.nothingChanged')}</p>
        {status.data_dir ? <p class="muted mono startup-path">{status.data_dir}</p> : null}
        {status.error?.detail ? <pre class="startup-detail">{status.error.detail}</pre> : null}
        <div class="startup-actions">
          <Button icon="folder" onClick={() => { api.openFolder('data').catch((e) => setProblem(errorMessage(e))); }}>
            {t('startup.openFolder')}
          </Button>
          <Button variant="primary" icon="refresh" disabled={busy} onClick={() => void attempt(api.retryStartup)}>
            {t('common.retry')}
          </Button>
        </div>
        {backups.length ? (
          <section class="startup-backups" aria-labelledby="startup-backups">
            <h2 id="startup-backups">{t('startup.backupsTitle')}</h2>
            <p class="muted">{t('startup.backupsBody')}</p>
            <ul>
              {backups.map((b) => (
                <li key={b.file_name}>
                  <span class="num">{formatDateTime(parseLocalDate(b.created_at))}</span>
                  <span class="muted">{t(`backups.kinds.${b.kind}`)}</span>
                  <Button size="sm" icon="history" disabled={busy} onClick={() => void attempt(() => api.restoreAtStartup(b.file_name))}>
                    {t('backups.restore')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {problem ? <p class="tone-warn">{problem}</p> : null}
      </div>
    </div>
  );
}
