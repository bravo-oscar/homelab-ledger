import { dismissToast, useToasts } from '../lib/toast.js';

export function ToastHost() {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return <div className="toastHost" role="status" aria-live="polite">
    {toasts.map(item => <div key={item.id} className={`toast ${item.kind}`}>
      <span>{item.message}</span>
      <button type="button" className="toastDismiss" aria-label="Dismiss notification" onClick={() => dismissToast(item.id)}>×</button>
    </div>)}
  </div>;
}
