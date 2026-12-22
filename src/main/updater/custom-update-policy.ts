export type CustomUpdateFeed =
  | { provider: 'generic'; url: string }
  | { provider: 'github'; owner: string; repo: string; releaseType: 'release' }

function upstream(path: string) {
  return /(?:^|\/)stablyai\/+orca(?:-hourly|-adhoc)?(?:\.git)?(?:\/|$)/i.test(path)
}

export function allowedUpdateRequest(input: string): boolean {
  try {
    const url = new URL(input)
    const path = decodeURIComponent(url.pathname)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !/[%\\]/.test(path) &&
      !upstream(path) &&
      !(/^stablyai\.github\.io\.?$/i.test(url.hostname) && /^\/orca(?:\/|$)/i.test(path))
    )
  } catch {
    return false
  }
}

export function resolveCustomUpdatePolicy(feed: unknown): CustomUpdateFeed | null {
  if (!feed || typeof feed !== 'object' || !('provider' in feed)) {
    return null
  }
  if (feed.provider === 'github' && 'owner' in feed && 'repo' in feed) {
    const owner = typeof feed.owner === 'string' ? feed.owner.trim() : ''
    const repo = typeof feed.repo === 'string' ? feed.repo.trim() : ''
    if (
      !/^[a-z0-9][a-z0-9-]*$/i.test(owner) ||
      !/^[a-z0-9_.-]+$/i.test(repo) ||
      /^\.+$/.test(repo) ||
      upstream(`${owner}/${repo}`)
    ) {
      return null
    }
    return { provider: 'github', owner, repo, releaseType: 'release' }
  }
  if (feed.provider !== 'generic' || !('url' in feed) || typeof feed.url !== 'string') {
    return null
  }
  if (!/^https:\/\//i.test(feed.url.trim())) {
    return null
  }
  try {
    const url = new URL(feed.url.trim())
    if (!allowedUpdateRequest(url.href) || url.search || url.hash) {
      return null
    }
    return { provider: 'generic', url: feed.url.trim() }
  } catch {
    return null
  }
}

export function customUpdatePublish(env: Record<string, string | undefined>) {
  const url = env.ORCA_CUSTOM_UPDATE_URL?.trim()
  return resolveCustomUpdatePolicy(
    url
      ? { provider: 'generic', url }
      : {
          provider: 'github',
          owner: env.ORCA_CUSTOM_GITHUB_OWNER,
          repo: env.ORCA_CUSTOM_GITHUB_REPO
        }
  )
}
