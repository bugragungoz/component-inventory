import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { t } from '../i18n';
import { IconButton } from './IconButton';
import { useModal } from './useModal';

export interface DialogProps {
  title: string;
  onClose: () => void;
  children?: ComponentChildren;
  actions?: ComponentChildren;
  size?: 'question' | 'form' | 'wide';
  /** Escape and the scrim close the dialog unless busy. */
  busy?: boolean;
  describedBy?: string;
  initialFocus?: string;
}

/**
 * Bugra Dialog (added in Bugra): modal on a scrim, focus moves in and is trapped, Escape closes,
 * focus returns to what opened it. Only floating layers carry a shadow.
 */
export function Dialog({ title, onClose, children, actions, size = 'form', busy = false, describedBy, initialFocus }: DialogProps) {
  const titleId = useId();
  const ref = useModal(onClose, { busy, initialFocus });

  return (
    // The second press of a double click on the button that opened the dialog lands here too: it must not close it.
    <div class="bg-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && e.detail < 2 && !busy) onClose(); }}>
      <div ref={ref} class={`bg-dialog bg-dialog-${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={describedBy}>
        <header class="bg-dialog-head">
          <h2 class="bg-dialog-title" id={titleId}>
            {title}
          </h2>
          <IconButton label={t('common.close')} icon="close" size="sm" onClick={onClose} disabled={busy} />
        </header>
        <div class="bg-dialog-body">{children}</div>
        {actions ? <footer class="bg-dialog-actions">{actions}</footer> : null}
      </div>
    </div>
  );
}
