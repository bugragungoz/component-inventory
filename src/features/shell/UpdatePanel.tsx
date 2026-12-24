/** The update part of About (docs/design/desktop-ui/updates.md): one state at a time, one filled button for the step ahead. */
import { Button } from '../../components/Button';
import { Spinner } from '../../components/Misc';
import { formatDate, formatNumber, formatTime, has, t } from '../../i18n';
import { settings } from '../../state/settings';
import { openUrl, PROJECT_URL } from './commands';
import { ReleaseNotes } from './ReleaseNotes';
import { cancelUpdate, checkForUpdate, installUpdate, loadUpdate, tryUpdateAgain, update } from './update';

const RELEASES_URL = `${PROJECT_URL}/releases`;
const megabytes = (bytes: number) => formatNumber(bytes / 1_000_000, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function UpdatePanel() {
  const { step, found, askedAt, progress, problem } = update.value;
  const version = found?.latest ?? '';
  const page = <Button onClick={() => openUrl(found?.url ?? RELEASES_URL)}>{t('update.page')}</Button>;
  if (step === 'loading') {
    const { done, total } = progress ?? { done: 0, total: 0 };
    const share = total > 0 ? Math.min(100, (done / total) * 100) : 0;
    return (
      <div class="update">
        <p class="num" role="status">{t('update.loading', { version, done: megabytes(done), total: megabytes(total) })}</p>
        <div class="progress" role="progressbar" aria-label={t('update.loadingLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}>
          <div class="progress-bar" style={{ width: `${share}%` }} />
        </div>
        <div class="inline-actions"><Button onClick={() => void cancelUpdate()}>{t('common.cancel')}</Button></div>
      </div>
    );
  }
  if (step === 'ready' || step === 'installing') {
    return (
      <div class="update">
        <p role="status"><strong>{t('update.ready', { version })}</strong></p>
        <p class="muted">{t('update.readyBody')}</p>
        <div class="inline-actions">
          <Button variant="primary" disabled={step === 'installing'} onClick={() => void installUpdate()}>{t('update.install')}</Button>
          {page}
        </div>
      </div>
    );
  }
  if (step === 'available') {
    const published = found?.published_at ? new Date(found.published_at) : null;
    return (
      <div class="update">
        <p role="status"><strong>{published ? t('update.availableFrom', { version, date: formatDate(published) }) : t('update.available', { version })}</strong></p>
        {found?.notes ? <ReleaseNotes text={found.notes} /> : null}
        {found?.file ? null : <p class="muted">{t(found?.no_file === 'no_installer' ? 'update.noInstaller' : 'update.onlyPage')}</p>}
        <div class="inline-actions">
          {found?.file ? <Button variant="primary" icon="download" onClick={() => void loadUpdate()}>{t('update.download')}</Button> : null}
          {page}
        </div>
      </div>
    );
  }
  if (step === 'error') {
    const key = `update.errors.${problem}`;
    return (
      <div class="update">
        <p class="tone-warn" role="alert">{t(problem && has(key) ? key : 'update.errors.other')}</p>
        <div class="inline-actions">
          <Button onClick={() => void tryUpdateAgain()}>{t('common.retry')}</Button>
          {found?.url ? page : null}
          <Button variant="quiet" onClick={() => openUrl(RELEASES_URL)}>{t('update.allVersions')}</Button>
        </div>
      </div>
    );
  }
  return (
    <div class="update">
      {step === 'current' && askedAt ? <p role="status">{t('update.current', { time: formatTime(askedAt) })}</p> : null}
      <div class="inline-actions">
        <Button disabled={step === 'asking' || !settings.value} onClick={() => void checkForUpdate(true)}>{t('update.look')}</Button>
        {step === 'asking' ? <Spinner label={t('common.loading')} /> : null}
      </div>
    </div>
  );
}
