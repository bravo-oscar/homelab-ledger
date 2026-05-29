# Product Plan

## One-liner

A local-first operations notebook and health console for homelabs.

## Principles

1. Local-first. No cloud dependency.
2. Boring storage. SQLite until it hurts.
3. Context over charts. Explain what matters and why.
4. Recovery matters as much as uptime.
5. Manual-first, automate later. Inventory needs to be useful before discovery gets clever.
6. Open-source friendly. Easy install, no enterprise nonsense.

## Core Entities

### Host

A machine, VM, LXC, NAS, switch, router, or VPS.

Important fields:

- name
- hostname/IP
- type
- environment
- access notes
- criticality

### Service

A thing users care about.

Important fields:

- name
- host
- URL/port
- kind
- criticality
- runbook
- backup policy

### Check

A test run against a host or service.

Examples:

- HTTP status
- TCP port open
- disk free over SSH
- systemd active
- Docker container running
- TLS expiry

### Incident

A period of degraded/broken state created by failed checks or manually by the operator.

### Dependency

A relationship showing that one service/host depends on another.

## Initial User Story

As a homelab owner, I want to open one page and see which services are healthy, which backups are stale, and what my recovery notes say, so that I do not have to remember everything from scratch when something breaks.
