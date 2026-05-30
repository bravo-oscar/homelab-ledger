# Project: Homelab Ledger device terminology
Goal: Make inventory language fit network gear better by using Device in the UI and adding parent/runs-on relationships for VMs/LXCs.

## Progress
- [ ] Step 1: Rename UI host wording -> Status: Done
- [ ] Step 2: Add parent device relationship -> Status: Done
- [ ] Step 3: Surface relationship hints in UI -> Status: Done
- [ ] Step 4: Verify, commit, push, watch CI -> Status: Done

## State/Context
- Project path: /home/claudio/.openclaw/workspace/projects/homelab-ledger
- Decision: Keep database table named hosts for now, use Device terminology in UI to avoid churn.
- Blockers: None
- QA: npm run check passed, npm run build passed, local API verified parent device relationship, GitHub Actions CI passed for commit 8bc42ea.
- Last Heartbeat Update: 2026-05-29 23:00 CDT
