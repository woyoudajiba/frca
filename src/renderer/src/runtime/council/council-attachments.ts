import { convertImageBlobToPng } from '@/lib/clipboard/images/image-blob-png'
import {
  parseCouncilMentions,
  resolveTurnRouting
} from '../../../../shared/council/council-mentions'
import type { CouncilConfiguration } from '../../../../shared/rpc-contract/council-params'
import { authorityKey } from '../../../../shared/execution-host/host-authority'

export type CouncilMessage = { text: string; files: File[] }

export function attachmentRecipients(config: CouncilConfiguration, text: string) {
  const { participants, synthesizerId } = config
  const parsed = parseCouncilMentions(text, participants)
  const { effectiveParticipantIds, effectiveSynthesizerId } = resolveTurnRouting({
    participants,
    configuredSynthesizerId: synthesizerId,
    parsed
  })
  const ids = new Set(effectiveParticipantIds)
  if (ids.size > 1) {
    ids.add(effectiveSynthesizerId)
  }
  return participants.filter((p) => ids.has(p.id))
}

const localPaths = new WeakMap<File, Promise<string>>()

async function saveLocalFile(file: File) {
  let path = ''
  try {
    path = window.api.fs.getPathForFile?.(file) ?? ''
  } catch {
    // A clipboard bitmap need not have a backing file.
  }
  if (path) {
    return path
  }
  if (file.type.startsWith('image/')) {
    const png = await convertImageBlobToPng(file, { downscaleToFit: true })
    const saved = await window.api.ui.saveClipboardImageAsTempFile({
      eventImageBytes: new Uint8Array(await png.arrayBuffer())
    })
    if (saved) {
      return saved
    }
  } else if (isText(file)) {
    return window.api.ui.savePastedTextAsFile({ text: await file.text() })
  }
  throw new Error('council_attachment_unavailable')
}

function isText(file: File) {
  return (
    file.type.startsWith('text/') ||
    /\.(?:txt|md|json|ts|tsx|js|jsx|css|html|csv|py|go|rs|java|yaml|yml|sql|xml)$/i.test(file.name)
  )
}

function pathFor(file: File) {
  const cached = localPaths.get(file)
  if (cached) {
    return cached
  }
  const saved = saveLocalFile(file).catch((error) => {
    localPaths.delete(file)
    throw error
  })
  localPaths.set(file, saved)
  return saved
}

const marker = '\n\n```council-attachments\n'
type Reference = { name: string; paths: { for: string[]; path: string }[]; preview?: string }

export function formatCouncilPrompt(text: string, refs: Reference[]) {
  // Keep pasted text and paths out of the routing syntax, even after a dangling code fence.
  const json = JSON.stringify(refs)
    .replaceAll('`', '\\u0060')
    .replaceAll('~', '\\u007e')
    .replaceAll('@', '\\u0040')
  const prompt = [text, marker, json, '\n```'].join('')
  if (prompt.length > 60000) {
    throw new Error('council_prompt_too_long')
  }
  return prompt
}

export function displayCouncilPrompt(prompt: string) {
  const start = prompt.lastIndexOf(marker)
  if (start !== -1 && prompt.endsWith('\n```')) {
    try {
      const data: unknown = JSON.parse(prompt.slice(start + marker.length, -4))
      if (
        Array.isArray(data) &&
        data.length &&
        data.every((entry) => typeof entry?.name === 'string' && Array.isArray(entry.paths))
      ) {
        return { text: prompt.slice(0, start), files: data.map((entry): string => entry.name) }
      }
    } catch {
      /* Ordinary Markdown. */
    }
  }
  return { text: prompt, files: [] }
}

export async function stageCouncilMessage(message: CouncilMessage, config: CouncilConfiguration) {
  const { text, files } = message
  if (!files.length) {
    return text
  }
  const recipients = attachmentRecipients(config, text)
  const refs: Reference[] = []
  const paths: string[] = []
  for (const file of files) {
    paths.push(await pathFor(file))
    const preview =
      isText(file) && file.size <= 4096 ? (await file.text()).slice(0, 1000) : undefined
    refs.push({
      name: file.name,
      paths: [],
      preview: preview?.includes('\0') ? undefined : preview
    })
  }
  const hosts = Map.groupBy(recipients, (p) =>
    JSON.stringify([authorityKey(p.workspace.authority), p.workspace.id])
  )
  for (const group of hosts.values()) {
    const { authority, id } = group[0].workspace
    if (authority.at !== 'local') {
      throw new Error('council_workspace_unavailable')
    }
    let hostPaths = paths
    if (authority.endpoint.kind === 'environment') {
      const { resolveAgentStagingWorktreePath, stageClientFilesForAgent } =
        await import('../files/imports/agent-file-staging')
      const runtimeEnvironmentId = authority.endpoint.environmentId
      const worktreePath = resolveAgentStagingWorktreePath(
        id,
        undefined,
        'local',
        runtimeEnvironmentId
      )
      if (!worktreePath) {
        throw new Error('council_workspace_unavailable')
      }
      const staged = await stageClientFilesForAgent(
        { runtimeEnvironmentId, worktreeId: id, worktreePath, expectedExecutionHostId: 'local' },
        paths,
        undefined,
        { keepNames: true }
      )
      if (staged.failed.length || staged.skipped.length || staged.staged.length !== paths.length) {
        throw new Error('council_attachment_upload_failed')
      }
      hostPaths = staged.staged.map((entry) => entry.hostPath)
    }
    const handles = group.map((p) => p.handle)
    refs.forEach((ref, i) => ref.paths.push({ for: handles, path: hostPaths[i] }))
  }
  return formatCouncilPrompt(text, refs)
}
