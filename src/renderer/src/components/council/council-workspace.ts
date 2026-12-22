import type { CouncilWorkspace } from '@/runtime/council/council-host-discovery'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import { normalizeRuntimePathForLocalPlatform } from '../../../../shared/file-access/cross-platform-path'

export function isLocalParticipant(p: CouncilParticipant) {
  return p.workspace.authority.endpoint.kind === 'self' && p.workspace.authority.at === 'local'
}

export function localWorkspace(p: CouncilParticipant): CouncilWorkspace {
  return { id: p.workspace.id, kind: p.workspaceKind, label: p.workspaceLabel || p.workspace.id }
}

export function assignCouncilWorkspace(
  participants: CouncilParticipant[],
  workspace: CouncilWorkspace
) {
  return participants.map((p) =>
    isLocalParticipant(p)
      ? {
          ...p,
          workspace: { ...p.workspace, id: workspace.id },
          workspaceKind: workspace.kind,
          workspaceLabel: workspace.label
        }
      : p
  )
}

export type WorkspaceOption = CouncilWorkspace & { path?: string }

export function matchingWorkspace(
  rows: WorkspaceOption[],
  path: string,
  platform: NodeJS.Platform
) {
  const expected = normalizeRuntimePathForLocalPlatform(path, platform)
  return rows.find(
    (row) => row.path && normalizeRuntimePathForLocalPlatform(row.path, platform) === expected
  )
}
