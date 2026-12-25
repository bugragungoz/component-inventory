import { useRef } from 'preact/hooks';
import { t } from '../i18n';
import { dismissToast, holdToast, releaseToast, toasts } from '../state/toasts';
import { tableRow, useFocusBack } from './focus';
import { Icon } from './Icon';
import { IconButton } from './IconButton';

const TONE_ICON = { info: 'info', ok: 'checkCircle', warn: 'alert' } as const;

/** Bugra Snackbar. Polite live region; one notice at a time, warnings stay beside it until closed. */
export function Snackbars() {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  useFocusBack(box, () => (before.current?.isConnected ? before.current : tableRow()));
  return (
    <div class="snackbars" role="status" aria-live="polite" ref={box}
      onFocusCapture={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) before.current = e.relatedTarget as HTMLElement | null; }}>
      {toasts.value.map((s) => (
        <div class={`bg-snackbar tone-${s.tone}`} key={s.id} onPointerEnter={() => holdToast(s.id)} onPointerLeave={() => releaseToast(s.id)}
          onFocusCapture={() => holdToast(s.id)} onBlurCapture={() => releaseToast(s.id)}>
          <Icon name={TONE_ICON[s.tone]} size={16} class={`tone-icon tone-${s.tone}`} />
          <p>{s.message}</p>
          {s.actionLabel ? (
            <button
              type="button"
              class="bg-btn bg-btn-sm bg-btn-quiet snackbar-action"
              onClick={async () => {
                dismissToast(s.id);
                await s.onAction?.();
              }}
            >
              {s.actionLabel}
            </button>
          ) : null}
          <IconButton label={t('common.close')} icon="close" size="sm" onClick={() => dismissToast(s.id)} />
        </div>
      ))}
    </div>
  );
}
