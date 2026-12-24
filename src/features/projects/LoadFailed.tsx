import { Button } from '../../components/Button';
import { EmptyState } from '../../components/Misc';
import { t } from '../../i18n';

/** Stands where a list would be when it could not be read, instead of a spinner that never ends. */
export function LoadFailed({ title, error, onRetry }: { title: string; error: string; onRetry: () => void }) {
  return (
    <div role="alert">
      <EmptyState icon="alert" title={title} actions={<Button icon="refresh" onClick={onRetry}>{t('common.retry')}</Button>}>{error}</EmptyState>
    </div>
  );
}
