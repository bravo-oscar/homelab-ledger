import { useEffect, useRef, useState, type FormEvent } from 'react';
import { settleDialog, useActiveDialog } from '../lib/dialogs.js';

export function DialogHost() {
  const request = useActiveDialog();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');

  useEffect(() => {
    if (request) setValue(request.defaultValue);
  }, [request?.id]);

  useEffect(() => {
    const node = dialogRef.current;
    if (!request || !node) return;
    // showModal gives us focus trapping and Esc for free; the attribute
    // fallback keeps older jsdom/browsers rendering something usable.
    if (typeof node.showModal === 'function') {
      if (!node.open) node.showModal();
    } else {
      node.setAttribute('open', '');
    }
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
      else node.removeAttribute('open');
    };
  }, [request?.id]);

  if (!request) return null;

  const cancelValue = request.kind === 'prompt' ? null : false;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    settleDialog(request.kind === 'prompt' ? value : true);
  };

  return <dialog
    ref={dialogRef}
    className="appDialog"
    aria-labelledby="appDialogTitle"
    onCancel={event => { event.preventDefault(); settleDialog(cancelValue); }}
  >
    <form onSubmit={submit} className="form">
      <h3 id="appDialogTitle">{request.title}</h3>
      {request.message && <p className="dialogMessage">{request.message}</p>}
      {request.kind === 'prompt' && <input autoFocus value={value} onChange={event => setValue(event.target.value)} aria-label={request.title} />}
      <div className="formActions">
        <button type="button" className="secondary" onClick={() => settleDialog(cancelValue)}>{request.cancelLabel}</button>
        <button type="submit" className={request.danger ? 'danger' : ''}>{request.confirmLabel}</button>
      </div>
    </form>
  </dialog>;
}
