import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { discoverCouncilHost } from '@/runtime/council/council-host-discovery'
import { appStoreActions } from '@/store/actions'
import { matchingWorkspace, type WorkspaceOption } from './council-workspace'

export async function discoverLocalWorkspaces(signal: AbortSignal): Promise<WorkspaceOption[]> {
  const { workspaces } = await discoverCouncilHost({ kind: 'local' }, signal)
  signal.throwIfAborted()
  return workspaces.map((workspace) => ({
    ...workspace,
    path: appStoreActions.getKnownWorktreeById(workspace.id, 'local')?.path
  }))
}

export async function openLocalCouncilFolder(signal: AbortSignal) {
  const path = await window.api.repos.pickFolder()
  if (!path || signal.aborted) {
    return null
  }
  const platform = getRendererAppPlatform()
  const existing = matchingWorkspace(await discoverLocalWorkspaces(signal), path, platform)
  if (existing) {
    return existing
  }
  // Git registration can promote a picked subdirectory to the checkout root.
  const repo = await appStoreActions.addRepoPath(path, 'folder', { runtimeEnvironmentId: null })
  if (!repo || signal.aborted) {
    return null
  }
  await appStoreActions.fetchWorktrees(repo.id, { executionHostId: 'local', forceFresh: true })
  const options = await discoverLocalWorkspaces(signal)
  const workspace = matchingWorkspace(options, repo.path, platform)
  if (!workspace) {
    throw new Error('council_folder_unavailable')
  }
  return workspace
}
