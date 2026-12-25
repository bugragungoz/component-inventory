/** Ctrl+K: finds every command and every setting by name, and shows its keys or where it stands. */
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { useModal } from '../../components/useModal';
import { t } from '../../i18n';
import { commandsOpen } from '../../state/ui';
import { allCommands, findCommands, type Command } from './commands';

export function CommandSearch() {
  const close = () => { commandsOpen.value = false; };
  const box = useModal(close);
  const id = useId();
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const all = useRef<Command[]>();
  all.current ??= allCommands();
  const found = findCommands(text, all.current);
  const chosen = found[Math.min(at, found.length - 1)];
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }), [at, text]);
  // Closed first: the command may open a window of its own, which then has the focus.
  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    queueMicrotask(c.run);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length) setAt((Math.min(at, found.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(chosen);
    }
  };
  return (
    <div class="bg-scrim commands-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && e.detail < 2) close(); }}>
      <div ref={box} class="commands" role="dialog" aria-modal="true" aria-label={t('commands.title')}>
        <label class="commands-field">
          <Icon name="search" size={17} />
          <input
            type="text" data-autofocus role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list" aria-label={t('commands.title')}
            aria-activedescendant={chosen ? `${id}-${found.indexOf(chosen)}` : undefined} placeholder={t('commands.placeholder')} value={text}
            onInput={(e) => { setText((e.currentTarget as HTMLInputElement).value); setAt(0); }} onKeyDown={onKey}
          />
        </label>
        <ul class="commands-list" id={`${id}-list`} role="listbox" aria-label={t('commands.title')} ref={list}>
          {found.map((c, i) => (
            // The list is driven from the field, which keeps the focus.
            <li key={c.id} id={`${id}-${i}`} role="option" aria-selected={c === chosen} onMouseMove={() => { if (at !== i) setAt(i); }} onMouseDown={(e) => e.preventDefault()} onClick={() => run(c)}>
              <Icon name={c.icon} size={16} />
              <span class="commands-label">{c.label}</span>
              <span class="commands-where">{c.keys ?? c.where}</span>
            </li>
          ))}
        </ul>
        {found.length ? null : <p class="commands-none" role="status">{t('commands.none')}</p>}
      </div>
    </div>
  );
}
