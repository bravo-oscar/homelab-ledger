import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon, type IconName } from './Icon.js';

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  icon?: IconName;
  keywords?: string;
  hint?: string;
  perform: () => void;
};

// ⌘K / Ctrl-K global launcher: fuzzy-filter every view, device, service and
// quick action into one keyboard-first jump list. Built on the native <dialog>
// so focus trapping and Esc come for free, matching DialogHost.
export function CommandPalette({ commands }: { commands: PaletteCommand[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(current => !current);
      }
    };
    const onOpenRequest = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('palette:open', onOpenRequest);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('palette:open', onOpenRequest);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setQuery('');
      setActive(0);
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands.slice(0, 60);
    return commands
      .filter(command => `${command.label} ${command.keywords ?? ''} ${command.hint ?? ''} ${command.group}`.toLowerCase().includes(needle))
      .slice(0, 60);
  }, [commands, query]);

  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function run(command: PaletteCommand | undefined) {
    if (!command) return;
    setOpen(false);
    command.perform();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(current => Math.min(current + 1, filtered.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(current => Math.max(current - 1, 0)); }
    else if (event.key === 'Enter') { event.preventDefault(); run(filtered[active]); }
  }

  return <dialog ref={dialogRef} className="palette" aria-label="Command palette" onClose={() => setOpen(false)} onClick={event => { if (event.target === dialogRef.current) setOpen(false); }}>
    <div className="paletteBox">
      <div className="paletteInputRow">
        <Icon name="search" size={18} />
        <input ref={inputRef} className="paletteInput" type="text" placeholder="Jump to a view, device, service, or action…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={onKeyDown} aria-label="Search commands" autoComplete="off" spellCheck={false} />
        <kbd className="paletteKbd">esc</kbd>
      </div>
      <ul className="paletteList" role="listbox" ref={listRef}>
        {filtered.length === 0 && <li className="paletteEmpty">No matches for “{query}”.</li>}
        {filtered.map((command, index) => <li
          key={command.id}
          role="option"
          aria-selected={index === active}
          className={index === active ? 'paletteItem active' : 'paletteItem'}
          onMouseMove={() => setActive(index)}
          onClick={() => run(command)}
        >
          <span className="paletteItemIcon">{command.icon ? <Icon name={command.icon} size={16} /> : null}</span>
          <span className="paletteItemLabel">{command.label}</span>
          <span className="paletteItemGroup">{command.hint ?? command.group}</span>
        </li>)}
      </ul>
    </div>
  </dialog>;
}
