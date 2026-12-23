import { useEffect, useMemo } from 'preact/hooks';
import { t } from '../../i18n';
import { autosave, type Autosave } from '../../state/autosave';
import { dismissToast, toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';

/**
 * Text of a project that stores itself while it is typed (src/state/autosave.ts), when the field is
 * left and when the screen goes away. When it cannot be stored it keeps waiting, and one notice says
 * so. `save` is the one of the first render: it may use `id`, which starts anew, and refs.
 */
export function useAutosave<T>(id: number, save: (value: T) => Promise<unknown>): Autosave<T> {
  const auto = useMemo(() => {
    let notice = 0;
    const saver: Autosave<T> = autosave<T>(async (value) => {
      await save(value);
      dismissToast(notice);
    }, (e) => {
      dismissToast(notice);
      notice = toast(t('projects.saveFailed', { error: errorMessage(e) }), { tone: 'warn', actionLabel: t('common.retry'), onAction: () => saver.flush() });
    });
    return saver;
  }, [id]);
  useEffect(() => () => void auto.flush(), [auto]);
  return auto;
}
