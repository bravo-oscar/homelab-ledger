// Last-run visibility for the background schedulers (backup sync, docker
// sync, retention, self-backup). The check runner keeps its own richer
// status; everything is merged by /api/system/info.
export type SchedulerRunStatus = {
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastError: string | null;
};

const statuses = new Map<string, SchedulerRunStatus>();

function statusFor(name: string): SchedulerRunStatus {
  let existing = statuses.get(name);
  if (!existing) {
    existing = { lastStartedAt: null, lastCompletedAt: null, lastError: null };
    statuses.set(name, existing);
  }
  return existing;
}

export function markSchedulerStart(name: string) {
  statusFor(name).lastStartedAt = new Date().toISOString();
}

export function markSchedulerDone(name: string, error?: unknown) {
  const status = statusFor(name);
  if (error !== undefined) {
    status.lastError = error instanceof Error ? error.message : String(error);
    return;
  }
  status.lastCompletedAt = new Date().toISOString();
  status.lastError = null;
}

export function schedulerStatuses(): Record<string, SchedulerRunStatus> {
  return Object.fromEntries([...statuses.entries()].map(([name, status]) => [name, { ...status }]));
}
