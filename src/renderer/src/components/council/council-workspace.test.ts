import { expect, it } from 'vitest'
import { participant } from '../../../../shared/council/council-turn.test-fixture'
import { assignCouncilWorkspace, matchingWorkspace } from './council-workspace'
import { quickParticipant } from './council-quick-meeting'

it('retargets only local slots, preserving model selection and the frozen roster across workspace kinds', () => {
  const folder = { id: 'folder:games', kind: 'folder', label: 'Games' } as const
  const git = { id: 'repo::/repo', kind: 'git-worktree', label: 'Repo' } as const
  const local = participant('second', {
    agent: 'codex',
    model: 'custom-model',
    effort: 'high',
    enabled: false,
    handle: 'codex-2'
  })
  const remote = participant('peer', {
    workspace: {
      id: 'folder:desk',
      authority: { at: 'local', endpoint: { kind: 'environment', environmentId: 'server' } }
    }
  })
  const ssh = participant('ssh', {
    workspace: { id: 'other', authority: { at: 'ssh:box', endpoint: { kind: 'self' } } }
  })
  const before = [participant('codex'), local, remote, ssh]
  const changed = assignCouncilWorkspace(before, git)
  expect(changed.slice(0, 2).map((p) => p.workspace.id)).toEqual(['repo::/repo', 'repo::/repo'])
  expect(changed[1]).toEqual({
    ...local,
    workspace: { id: 'repo::/repo', authority: { at: 'local', endpoint: { kind: 'self' } } },
    workspaceKind: 'git-worktree',
    workspaceLabel: 'Repo'
  })
  expect(changed[2]).toBe(remote)
  expect(changed[3]).toBe(ssh)
  expect(local.workspace.id).toBe('folder:desk')
  const [moved] = assignCouncilWorkspace(changed, folder)
  expect(moved.workspaceKind).toBe('folder')
  expect(quickParticipant('gemini', folder, true).workspace).toEqual(moved.workspace)
})

it('matches only the selected directory, respecting host-specific path rules', () => {
  const root = { id: 'repo', kind: 'git-worktree', label: 'Example', path: 'D:/Example' } as const
  const child = {
    id: 'folder:child',
    kind: 'folder',
    label: 'Example',
    path: 'D:/Example/child'
  } as const
  expect(matchingWorkspace([root, child], 'd:\\example\\Child\\', 'win32')?.id).toBe('folder:child')
  expect(matchingWorkspace([root], 'D:/Example/child', 'win32')).toBeUndefined()
  expect(matchingWorkspace([{ ...root, path: '/Example' }], '/example', 'linux')).toBeUndefined()
})
