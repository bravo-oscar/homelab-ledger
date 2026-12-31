import type { Toast } from '../lib/toast.js';
import { dismissToast, useToasts } from '../lib/toast.js';

function ToastCard({ item }: { item: Toast }) {
  return <div className={`toast ${item.kind}`}>
    <span>{item.message}</span>
    <button type="button" className="toastDismiss" aria-label="Dismiss notification" onClick={() => dismissToast(item.id)}>×</button>
  </div>;
}

// Two always-present live regions: errors are assertive (interrupt the screen
// reader before the toast auto-dismisses), everything else is polite. Keeping
// both regions mounted even when empty makes announcements reliable.
export function ToastHost() {
  const toasts = useToasts();
  const errors = toasts.filter(item => item.kind === 'error');
  const others = toasts.filter(item => item.kind !== 'error');
  return <div className="toastHost">
    <div className="toastLane" role="alert" aria-live="assertive">
      {errors.map(item => <ToastCard key={item.id} item={item} />)}
    </div>
    <div className="toastLane" role="status" aria-live="polite">
      {others.map(item => <ToastCard key={item.id} item={item} />)}
    </div>
  </div>;
}
