# Extending Health Checks

Health checks are dispatched through a kind → handler registry in
`packages/api/src/checkRunner.ts`. The built-in kinds are `http`, `tcp`,
`smtp`, `heartbeat` (dead-man's-switch ping window), `ping` (system ping
binary), `dns` (A/AAAA resolution), `ssh-disk`, and `ssh-systemd`; new kinds
plug into the same incident lifecycle, history, and service status rollup
without touching the runner.

## SSH check kinds

`ssh-disk` (target `user@host` or `user@host:/mount`) runs `df -P` remotely
and grades usage: healthy below 85%, degraded at 85%, down at 95% or when the
host is unreachable. `ssh-systemd` (target `user@host:unit-name`) runs
`systemctl is-active`. Both shell out to the system `ssh` binary with
`BatchMode=yes` (never prompts — missing keys fail fast instead of hanging),
`ConnectTimeout=5`, and `StrictHostKeyChecking=accept-new`.

Setup: create a low-privilege account on the target, and give the user
running the ledger a passwordless key for it
(`ssh-keygen && ssh-copy-id monitor@host`). Test with
`ssh -o BatchMode=yes monitor@host df -P /` from the ledger machine first —
if that works, the check works. Targets are strictly validated (no spaces,
quotes, or leading dashes), so arbitrary remote commands cannot be smuggled
through check targets.

## The handler contract

```ts
import { registerCheckKind, type CheckContext, type CheckOutcome } from './checkRunner.js';

registerCheckKind('dns', async (check: CheckContext): Promise<CheckOutcome> => {
  // check.target is whatever the operator typed into the check's target field.
  // Service context rides along: check.service_name, check.tls_mode,
  // check.desired_hostname.
  const addresses = await dns.promises.resolve4(check.target);
  return addresses.length > 0
    ? { status: 'healthy', message: `DNS resolves to ${addresses.join(', ')}` }
    : { status: 'down', message: 'No A records' };
});
```

Rules:

- Return `status` (`healthy` / `degraded` / `down` / `unknown`) and a short
  operator-readable `message`. The message is stored verbatim in check history
  and quoted in auto-opened incidents.
- Throwing records the check as `down` with the error message — so just let
  network errors propagate.
- Handlers must be read-only probes. Per project principles, a check observes;
  it never restarts, cleans up, or mutates the thing it checks.
- Keep a timeout in the handler (the built-ins use 5–8s). The runner limits
  concurrency (`CHECK_CONCURRENCY`, default 8) but does not impose timeouts.

## Wiring a new kind in

1. Register the handler at startup, before the first run — the simplest place
   is a module imported by `server.ts` (the built-ins register at the bottom of
   the handler section in `checkRunner.ts`).
2. Add the kind to `checkKindSchema` in `packages/shared/src/schemas/check.ts`
   and to the kind `<select>` in `packages/web/src/components/MonitoringView.tsx`
   so operators can pick it in the UI. (API routes accept any kind string, so
   this step is UI polish, not a gate.)
3. Add a test — `packages/api/src/checkRunner.test.ts` shows the pattern:
   register a kind, insert a service + check into a temp database, call
   `runChecks()`, and assert on the recorded result.

A check row whose kind has no registered handler records an `unknown` result
("No handler registered for check kind …") instead of being silently skipped,
so a typo'd kind surfaces in the UI rather than disappearing.
