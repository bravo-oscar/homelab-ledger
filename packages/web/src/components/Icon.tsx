import type { ReactElement } from 'react';

// Small inline line-icon set (lucide-style, 24x24, 1.7 stroke) so the UI and
// especially the collapsed nav rail read clearly without a glyph font or an
// icon dependency. Icons inherit color via currentColor.
export type IconName =
  | 'dashboard' | 'infrastructure' | 'containers' | 'metrics' | 'review' | 'incidents'
  | 'inventory' | 'add' | 'import' | 'discovery' | 'monitoring' | 'proxy'
  | 'relationships' | 'recovery' | 'audit' | 'sun' | 'moon' | 'auto' | 'search'
  | 'refresh' | 'export' | 'chevronLeft' | 'chevronRight' | 'menu' | 'close';

const PATHS: Record<IconName, ReactElement> = {
  dashboard: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  infrastructure: <><rect x="3" y="4" width="18" height="6" rx="1.5" /><rect x="3" y="14" width="18" height="6" rx="1.5" /><line x1="7" y1="7" x2="7.01" y2="7" /><line x1="7" y1="17" x2="7.01" y2="17" /></>,
  containers: <><path d="M12 2.5l8 4.5v9l-8 4.5-8-4.5v-9l8-4.5z" /><path d="M4 7l8 4.5 8-4.5" /><path d="M12 11.5V20.5" /></>,
  metrics: <path d="M3 12h4l3 8 4-16 3 8h4" />,
  review: <><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9.5 4V3h5v1" /><path d="M9 13.5l2 2 4-4" /></>,
  incidents: <><path d="M12 3.2l9 16.3H3L12 3.2z" /><line x1="12" y1="10" x2="12" y2="14" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
  inventory: <><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></>,
  add: <><circle cx="12" cy="12" r="9" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></>,
  import: <><path d="M12 15V4" /><path d="M8 8l4-4 4 4" /><path d="M4 16v2.5a1 1 0 001 1h14a1 1 0 001-1V16" /></>,
  discovery: <><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></>,
  monitoring: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></>,
  proxy: <><circle cx="6" cy="18" r="2.4" /><circle cx="18" cy="6" r="2.4" /><path d="M8.4 18H14a3 3 0 003-3V8.4" /></>,
  relationships: <><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="6" r="2.4" /><circle cx="18" cy="18" r="2.4" /><path d="M8.2 10.9l7.6-3.7M8.2 13.1l7.6 3.7" /></>,
  recovery: <><path d="M4 4v5h5" /><path d="M20 12a8 8 0 10-3 6.2" /></>,
  audit: <><line x1="9" y1="6" x2="20" y2="6" /><line x1="9" y1="12" x2="20" y2="12" /><line x1="9" y1="18" x2="20" y2="18" /><circle cx="4.5" cy="6" r="1.1" /><circle cx="4.5" cy="12" r="1.1" /><circle cx="4.5" cy="18" r="1.1" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 019.5 4 7 7 0 1020 14.5z" />,
  auto: <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 010 18z" fill="currentColor" stroke="none" /></>,
  search: <><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></>,
  refresh: <><path d="M21 12a9 9 0 11-2.6-6.4" /><path d="M21 3v5h-5" /></>,
  export: <><path d="M12 4v11" /><path d="M8 11l4 4 4-4" /><path d="M4 18v1.5a1 1 0 001 1h14a1 1 0 001-1V18" /></>,
  chevronLeft: <path d="M15 6l-6 6 6 6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  menu: <><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></>,
  close: <><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></>
};

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
