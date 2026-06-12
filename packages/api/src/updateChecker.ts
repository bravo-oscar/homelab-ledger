// Read-only "update available" detection for container images: compare the
// digest the registry serves for a tag against the digest running locally.
// Show, never apply — per project principles the operator decides what to pull.

export type ImageRef = { registry: string; repository: string; tag: string };

// Parse a docker image reference into registry/repository/tag. Bare names
// ("nginx", "nginx:1.27") live in docker.io/library; sha-pinned references
// return null because there is nothing to compare.
export function parseImageRef(image: string): ImageRef | null {
  if (!image || image.includes('@sha256:') || image.startsWith('sha256:')) return null;
  let rest = image;
  let registry = 'registry-1.docker.io';
  const firstSlash = rest.indexOf('/');
  if (firstSlash > 0) {
    const candidate = rest.slice(0, firstSlash);
    // A registry host contains a dot, a colon, or is "localhost".
    if (candidate.includes('.') || candidate.includes(':') || candidate === 'localhost') {
      registry = candidate === 'docker.io' ? 'registry-1.docker.io' : candidate;
      rest = rest.slice(firstSlash + 1);
    }
  }
  const lastColon = rest.lastIndexOf(':');
  let tag = 'latest';
  if (lastColon > 0 && !rest.slice(lastColon + 1).includes('/')) {
    tag = rest.slice(lastColon + 1);
    rest = rest.slice(0, lastColon);
  }
  if (!rest) return null;
  const repository = registry === 'registry-1.docker.io' && !rest.includes('/') ? `library/${rest}` : rest;
  return { registry, repository, tag };
}

const MANIFEST_ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json'
].join(', ');

// Standard registry v2 bearer-token challenge: an anonymous HEAD gets a 401
// with a WWW-Authenticate header pointing at the token service. Works for
// Docker Hub, ghcr.io, quay.io, and self-hosted registries alike.
async function anonymousToken(challenge: string, repository: string): Promise<string | null> {
  const realm = /realm="([^"]+)"/.exec(challenge)?.[1];
  if (!realm) return null;
  const service = /service="([^"]+)"/.exec(challenge)?.[1];
  const url = new URL(realm);
  if (service) url.searchParams.set('service', service);
  url.searchParams.set('scope', `repository:${repository}:pull`);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const body = await response.json() as { token?: string; access_token?: string };
  return body.token ?? body.access_token ?? null;
}

export async function fetchRemoteDigest(ref: ImageRef): Promise<string | null> {
  const manifestUrl = `https://${ref.registry}/v2/${ref.repository}/manifests/${ref.tag}`;
  const head = (token?: string) => fetch(manifestUrl, {
    method: 'HEAD',
    headers: { Accept: MANIFEST_ACCEPT, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(8000)
  });

  let response = await head();
  if (response.status === 401) {
    const challenge = response.headers.get('www-authenticate');
    if (!challenge) return null;
    const token = await anonymousToken(challenge, ref.repository);
    if (!token) return null;
    response = await head(token);
  }
  if (!response.ok) return null;
  return response.headers.get('docker-content-digest');
}

// Pull the digest for this ref out of `docker image inspect` RepoDigests
// (entries look like "ghcr.io/owner/app@sha256:..."). Matching is by
// repository so tag drift doesn't hide the comparison.
export function localDigestFor(ref: ImageRef, repoDigests: string[]): string | null {
  for (const entry of repoDigests) {
    const at = entry.indexOf('@');
    if (at < 0) continue;
    const repoPart = entry.slice(0, at);
    const digest = entry.slice(at + 1);
    const normalized = repoPart.includes('/') && (repoPart.split('/')[0].includes('.') || repoPart.split('/')[0].includes(':'))
      ? repoPart
      : `docker.io/${repoPart.includes('/') ? repoPart : `library/${repoPart}`}`;
    const refFull = `${ref.registry === 'registry-1.docker.io' ? 'docker.io' : ref.registry}/${ref.repository}`;
    const refShort = ref.registry === 'registry-1.docker.io' ? `docker.io/${ref.repository.replace(/^library\//, '')}` : refFull;
    if (normalized === refFull || normalized === refShort) return digest;
  }
  return null;
}
