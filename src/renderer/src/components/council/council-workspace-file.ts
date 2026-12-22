import { resolveWorkspaceDirectory } from '@/lib/workspace/paths/workspace-directory'
import { worktreeHostFoldsUnicodeSpellings } from '@/runtime/hosts/platform/worktree-host-folds-unicode-spellings'
import { isPathInsideWorktree } from '../../../../shared/terminal/links/terminal-links'
import { useAppStore } from '@/store'
import {
  getRuntimeTargetHostId,
  hostRouteForAuthority,
  runtimeTargetEnvironmentId
} from '@/runtime/rpc/targets/runtime-client-target'
import { openDetectedFilePath } from '@/components/terminal-pane/links/files/terminal-file-open-routing'
import { nativeChatFileOpenDeps } from '@/components/native-chat/links/actions/native-chat-link-target-actions'
import { resolveNativeChatFileLink } from '@/components/native-chat/links/actions/native-chat-file-link'
import { showFileLinkUnresolvedToast } from '@/components/native-chat/links/actions/native-chat-file-link-toasts'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import { getTerminalFileContext } from '@/components/terminal-pane/host-files/terminal-file-path-mapping'
import { statConfinedFile } from '@/components/terminal-pane/links/files/terminal-file-open-deps'
import { readWorktreeFileContent } from '@/runtime/files/reads/runtime-file-read-client'

function resolveFile(href: string, author: CouncilParticipant) {
  const { id: worktreeId, authority } = author.workspace
  const { target, at } = hostRouteForAuthority(authority)
  const worktreePath =
    at === 'local'
      ? resolveWorkspaceDirectory(
          useAppStore.getState(),
          worktreeId,
          getRuntimeTargetHostId(target)
        )
      : null
  if (!worktreePath) {
    return
  }
  const context = {
    worktreeId,
    worktreePath,
    runtimeEnvironmentId: runtimeTargetEnvironmentId(target)
  }
  const file = resolveNativeChatFileLink(href, context)
  if (
    !file ||
    !isPathInsideWorktree(file.absolutePath, worktreePath, {
      foldUnicode: worktreeHostFoldsUnicodeSpellings(worktreeId, worktreePath)
    })
  ) {
    return
  }
  return { context, file }
}

export function openCouncilFile(href: string, author: CouncilParticipant) {
  const resolved = resolveFile(href, author)
  const unresolved = () => showFileLinkUnresolvedToast(href)
  if (!resolved) {
    unresolved()
    return
  }
  const { file, context } = resolved
  openDetectedFilePath(file.absolutePath, file.line, file.column, {
    ...nativeChatFileOpenDeps(file, context),
    confineToWorktree: true,
    onContainmentRefused: unresolved
  })
}

export async function resolveCouncilFile(
  href: string,
  author: CouncilParticipant,
  signal: AbortSignal
) {
  const resolved = resolveFile(href, author)
  if (!resolved) {
    return null
  }
  const { file, context } = resolved
  const owner = getTerminalFileContext(
    context.worktreeId,
    context.worktreePath,
    context.runtimeEnvironmentId
  )
  if (
    !owner.sourceHostResolved ||
    owner.connectionId ||
    runtimeTargetEnvironmentId(owner.target) !== context.runtimeEnvironmentId
  ) {
    return null
  }
  const confined = await statConfinedFile(owner, file.absolutePath, () => !signal.aborted, {
    onOpenFailure: () => {}
  })
  if (!confined || signal.aborted) {
    return null
  }
  return { owner, path: file.absolutePath }
}

export async function readCouncilFile(
  href: string,
  author: CouncilParticipant,
  signal: AbortSignal
) {
  const file = await resolveCouncilFile(href, author, signal)
  if (!file) {
    return null
  }
  const result = await readWorktreeFileContent(file.owner, file.path)
  if (result.isBinary || result.content.length > 2_000_000) {
    return null
  }
  return result.content
}
