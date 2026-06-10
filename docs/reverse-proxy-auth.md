# Reverse-Proxy Auth Guide

Homelab Ledger has no built-in authentication. The supported way to protect it
is to keep it LAN/VPN-only, or to put an authenticating reverse proxy in front
of it. This guide covers both.

## Baseline: never expose it raw

- Bind the API to localhost or a LAN address (`HOST=127.0.0.1` or a private IP).
- Do not port-forward it from your router.
- Everything below assumes the proxy is the only thing that can reach the app.

## Option 1: VPN-only (simplest)

If the Ledger host is reachable over Tailscale, WireGuard, or another VPN, you
may not need a proxy at all. Bind to the VPN interface address and rely on VPN
membership as authentication. With Tailscale, `tailscale serve` adds HTTPS with
identity baked in:

```bash
tailscale serve --bg 4010
```

## Option 2: Caddy with basic auth

Good enough for a single operator. Generate a password hash, then front the app:

```bash
caddy hash-password
```

```caddyfile
ledger.example.lab {
  basic_auth {
    operator $2a$14$REPLACE_WITH_HASH
  }
  reverse_proxy 127.0.0.1:4010
}
```

## Option 3: Caddy + forward auth (Authelia / authentik)

For SSO, MFA, or multiple users, use a forward-auth provider. Example with
Authelia:

```caddyfile
ledger.example.lab {
  forward_auth authelia:9091 {
    uri /api/authz/forward-auth
    copy_headers Remote-User Remote-Groups Remote-Email
  }
  reverse_proxy 127.0.0.1:4010
}
```

Homelab Ledger records the `Remote-User` header in its audit log for every
mutating request, so with forward auth you get per-user attribution for free.
Without it, audit entries show `anonymous`.

## Option 4: nginx with basic auth

```nginx
server {
  listen 443 ssl;
  server_name ledger.example.lab;

  auth_basic "Homelab Ledger";
  auth_basic_user_file /etc/nginx/ledger.htpasswd;

  location / {
    proxy_pass http://127.0.0.1:4010;
    proxy_set_header Remote-User $remote_user;
  }
}
```

Create the htpasswd file with `htpasswd -c /etc/nginx/ledger.htpasswd operator`.
Passing `Remote-User` through makes the audit log attribute actions to the
basic-auth user.

## Hardening notes

- Use HTTPS at the proxy; Caddy does this automatically with a real domain.
- The audit trail trusts the `Remote-User` header, so make sure only the proxy
  can reach the app — otherwise anyone on the network can spoof it.
- Discovery scans, check runs, and deletes are all unauthenticated API calls
  today. Treat proxy auth as protecting the whole app, not individual actions.
