import { useEffect, useState } from 'react';
import { useStoreOverview } from '../lib/apiStore.js';

// A slim indeterminate bar pinned to the top of the viewport whenever any
// resource fetch is in flight, so the app reads as alive during the first paint
// and on background refreshes instead of looking frozen. It lingers briefly
// after the last request so quick fetches still register visually.
export function TopProgressBar() {
  const { pending } = useStoreOverview();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (pending > 0) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), 400);
    return () => window.clearTimeout(timer);
  }, [pending]);

  if (!visible) return null;
  return <div className="topProgress" role="presentation" aria-hidden="true"><span className="topProgressBar" /></div>;
}
