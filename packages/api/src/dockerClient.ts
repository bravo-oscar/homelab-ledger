import http from 'node:http';

// Read-only Docker Engine API client. Talks to local unix sockets
// (unix:///var/run/docker.sock) or plain tcp endpoints (tcp://host:2375).
// It only ever issues GETs — listing and inspecting, never starting,
// stopping, pulling, or pruning anything.

export type DockerHostConfig = { label: string; endpoint: string };

export type DockerContainer = {
  id: string;
  name: string;
  image: string;
  imageId: string;
  state: string;
  status: string;
  restartCount: number;
};

// DOCKER_HOSTS format: "label=endpoint,label=endpoint", e.g.
// "local=unix:///var/run/docker.sock,nas=tcp://192.168.1.20:2375"
export function dockerHosts(env = process.env.DOCKER_HOSTS): DockerHostConfig[] {
  if (!env?.trim()) return [];
  return env.split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
    const separator = entry.indexOf('=');
    if (separator <= 0) return { label: entry.replace(/^(unix|tcp|http):.*/, '') || 'docker', endpoint: entry };
    return { label: entry.slice(0, separator).trim(), endpoint: entry.slice(separator + 1).trim() };
  }).filter(host => host.label && host.endpoint);
}

function requestOptions(endpoint: string, path: string): http.RequestOptions {
  if (endpoint.startsWith('unix://')) {
    return { socketPath: endpoint.slice('unix://'.length), path, method: 'GET' };
  }
  const url = new URL(endpoint.replace(/^tcp:/, 'http:'));
  return { host: url.hostname, port: Number(url.port || 2375), path, method: 'GET' };
}

function dockerGet<T>(endpoint: string, path: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = http.request({ ...requestOptions(endpoint, path), timeout: Number(process.env.DOCKER_API_TIMEOUT_MS ?? 8000) }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        if ((response.statusCode ?? 0) >= 400) return reject(new Error(`Docker API ${path} responded ${response.statusCode}`));
        try { resolve(JSON.parse(body) as T); } catch { reject(new Error(`Docker API ${path} returned unparseable JSON`)); }
      });
    });
    request.on('timeout', () => request.destroy(new Error(`Docker API ${path} timed out`)));
    request.on('error', reject);
    request.end();
  });
}

type ContainerListEntry = { Id: string; Names?: string[]; Image?: string; ImageID?: string; State?: string; Status?: string };
type ContainerInspect = { RestartCount?: number };
type ImageInspect = { RepoDigests?: string[] };

export async function listContainers(endpoint: string): Promise<DockerContainer[]> {
  const entries = await dockerGet<ContainerListEntry[]>(endpoint, '/containers/json?all=1');
  const containers: DockerContainer[] = [];
  for (const entry of entries) {
    let restartCount = 0;
    try {
      const inspect = await dockerGet<ContainerInspect>(endpoint, `/containers/${entry.Id}/json`);
      restartCount = inspect.RestartCount ?? 0;
    } catch {
      // Inspect is best-effort; a vanished container should not fail the sync.
    }
    containers.push({
      id: entry.Id,
      name: (entry.Names?.[0] ?? entry.Id.slice(0, 12)).replace(/^\//, ''),
      image: entry.Image ?? '',
      imageId: entry.ImageID ?? '',
      state: entry.State ?? 'unknown',
      status: entry.Status ?? '',
      restartCount
    });
  }
  return containers;
}

// Repo digests let the update checker compare what's running against the
// registry. Locally built images have none and are skipped upstream.
export async function imageRepoDigests(endpoint: string, image: string): Promise<string[]> {
  try {
    const inspect = await dockerGet<ImageInspect>(endpoint, `/images/${encodeURIComponent(image)}/json`);
    return inspect.RepoDigests ?? [];
  } catch {
    return [];
  }
}
