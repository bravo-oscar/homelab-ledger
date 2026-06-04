type AdminHiddenNoticeProps = {
  onEnableAdminControls: () => void;
};

export function AdminHiddenNotice({ onEnableAdminControls }: AdminHiddenNoticeProps) {
  return <section className="panel emptyState">
    <strong>Admin controls are hidden.</strong>
    <p>Turn on Admin controls when you need to add, import, discover, or edit inventory.</p>
    <button className="secondary small" onClick={onEnableAdminControls}>Enable admin controls</button>
  </section>;
}
