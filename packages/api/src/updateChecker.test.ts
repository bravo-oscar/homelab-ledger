import { describe, expect, it } from 'vitest';
import { localDigestFor, parseImageRef } from './updateChecker.js';

describe('parseImageRef', () => {
  it('expands bare official images to docker.io/library', () => {
    expect(parseImageRef('nginx')).toEqual({ registry: 'registry-1.docker.io', repository: 'library/nginx', tag: 'latest' });
    expect(parseImageRef('nginx:1.27')).toEqual({ registry: 'registry-1.docker.io', repository: 'library/nginx', tag: '1.27' });
  });

  it('keeps user namespaces on docker hub', () => {
    expect(parseImageRef('louislam/uptime-kuma:1')).toEqual({ registry: 'registry-1.docker.io', repository: 'louislam/uptime-kuma', tag: '1' });
  });

  it('parses explicit registries and ports', () => {
    expect(parseImageRef('ghcr.io/owner/app:v2')).toEqual({ registry: 'ghcr.io', repository: 'owner/app', tag: 'v2' });
    expect(parseImageRef('registry.lab:5000/team/tool')).toEqual({ registry: 'registry.lab:5000', repository: 'team/tool', tag: 'latest' });
  });

  it('returns null for sha-pinned or empty references', () => {
    expect(parseImageRef('nginx@sha256:abc')).toBeNull();
    expect(parseImageRef('sha256:abc')).toBeNull();
    expect(parseImageRef('')).toBeNull();
  });
});

describe('localDigestFor', () => {
  it('matches hub images with and without the docker.io prefix', () => {
    const ref = parseImageRef('nginx:1.27')!;
    expect(localDigestFor(ref, ['nginx@sha256:aaa'])).toBe('sha256:aaa');
    expect(localDigestFor(ref, ['docker.io/library/nginx@sha256:bbb'])).toBe('sha256:bbb');
  });

  it('matches explicit registries exactly', () => {
    const ref = parseImageRef('ghcr.io/owner/app:v2')!;
    expect(localDigestFor(ref, ['ghcr.io/owner/app@sha256:ccc'])).toBe('sha256:ccc');
    expect(localDigestFor(ref, ['ghcr.io/other/app@sha256:ddd'])).toBeNull();
  });

  it('returns null when there is no repo digest', () => {
    const ref = parseImageRef('nginx')!;
    expect(localDigestFor(ref, [])).toBeNull();
  });
});
