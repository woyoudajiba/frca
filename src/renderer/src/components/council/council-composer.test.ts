import { expect, it } from 'vitest'
import { participant, turn } from '../../../../shared/council/council-turn.test-fixture'
import type { CouncilSession } from '../../../../shared/council/council-types'
import { parseCouncilMentions } from '../../../../shared/council/council-mentions'
import { CouncilFollowUps } from '@/runtime/council/council-follow-ups'
import { codeBuddyCouncilModels } from '@/runtime/council/council-host-discovery'
import {
  attachmentRecipients,
  formatCouncilPrompt,
  displayCouncilPrompt
} from '@/runtime/council/council-attachments'
import { councilModelGroups, councilEfforts, toggleCouncilModel } from './council-model-selection'

const session: CouncilSession = {
  id: 'c1',
  title: 'Review',
  mode: 'discussion',
  anonymousReview: false,
  revision: 2,
  createdAt: '',
  updatedAt: '',
  participants: [participant('antigravity'), participant('codex')],
  synthesizerId: 'antigravity'
}

it('keeps model variants distinct across hosts, preserves IDs on re-enable and repairs the synthesizer', () => {
  const local = session.participants[0]
  const remote = participant('server', {
    agent: 'antigravity',
    handle: 'agy-neon',
    workspace: {
      ...local.workspace,
      authority: { at: 'local', endpoint: { kind: 'environment', environmentId: 'server' } }
    }
  })
  const roster = { ...session, participants: [local, remote] }
  const neon = {
    id: 'm1',
    label: 'Neon',
    isDefault: true,
    levelVariants: true as const,
    efforts: [{ value: 'high', label: 'High' }]
  }
  const opus = { ...neon, id: 'm2', label: 'Opus' }
  expect(councilEfforts(neon, true)).toEqual([{ id: 'high', label: 'High' }])
  const first = toggleCouncilModel(roster, [local], neon, () => 'unused')
  const both = toggleCouncilModel(first, [first.participants[0]], opus, () => 'second')
  const [group, other] = councilModelGroups(both.participants)
  expect(other).toEqual([remote])
  expect(group.map((p) => [p.id, p.handle, p.model])).toEqual([
    ['antigravity', 'agy-neon-2', 'm1'],
    ['second', 'agy-opus', 'm2']
  ])
  const off = toggleCouncilModel(both, group, neon, () => 'new')
  expect(off.synthesizerId).toBe('server')
  const again = toggleCouncilModel(off, councilModelGroups(off.participants)[0], neon, () => 'new')
  expect(again.participants).toEqual(both.participants)
})

it('keeps WorkBuddy variants independent of Antigravity in the same workspace and role', () => {
  const work = participant('work', { agent: 'codebuddy', handle: 'workbuddy', enabled: false })
  const config = { ...session, participants: [...session.participants, work] }
  const choices = codeBuddyCouncilModels([])
  const fast = choices.find((m) => m.id === 'fast-model')!
  const deep = choices.find((m) => m.id === 'deep-model')!
  const first = toggleCouncilModel(config, [work], fast, () => 'unused')
  const withEffort = {
    ...first,
    participants: first.participants.map((p) =>
      p.id === work.id ? { ...p, effort: 'minimal' } : p
    )
  }
  const group = councilModelGroups(withEffort.participants).find(
    (rows) => rows[0].agent === 'codebuddy'
  )!
  const both = toggleCouncilModel(withEffort, group, deep, () => 'second')
  const groups = councilModelGroups(both.participants)
  expect(groups.map((rows) => rows.map((p) => p.id))).toEqual([
    ['antigravity'],
    ['codex'],
    ['work', 'second']
  ])
  expect(
    groups[2].map(({ handle, displayName, model, effort }) => [handle, displayName, model, effort])
  ).toEqual([
    ['workbuddy-fast', 'WorkBuddy · Fast', 'fast-model', 'minimal'],
    ['workbuddy-deep', 'WorkBuddy · Deep', 'deep-model', undefined]
  ])
  expect(parseCouncilMentions('@workbuddy-fast @@workbuddy-deep', both.participants)).toEqual({
    mentionedParticipantIds: ['work'],
    referenceParticipantIds: ['second'],
    ambiguous: []
  })
})

it('fills missing CodeBuddy effort menus without replacing live model or chat choices', () => {
  const choices = codeBuddyCouncilModels([])
  expect(choices.map((m) => m.id)).toEqual([
    'default-model',
    'fast-model',
    'balanced-model',
    'primary-model',
    'deep-model'
  ])
  const base = { id: 'account-model', label: 'Account model', isDefault: true, efforts: [] }
  const [unknown, live] = codeBuddyCouncilModels([
    base,
    { ...base, id: 'live', chatEfforts: [{ value: 'off', label: 'Off' }] }
  ])
  expect(unknown.id).toBe('account-model')
  expect(councilEfforts(unknown, false).map((choice) => choice.id)).toEqual([
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max'
  ])
  expect(councilEfforts(live, false)).toEqual([{ id: 'off', label: 'Off' }])
})

it('keeps attachment text and paths out of participant routing and stages only for responders', () => {
  const text = '@codex review'
  const prompt = formatCouncilPrompt(text, [
    {
      name: '@agy.txt',
      paths: [{ for: ['codex'], path: 'C:\\work\\@agy.txt' }],
      preview: '``` @agy @@codex'
    }
  ])
  expect(parseCouncilMentions(prompt, session.participants)).toEqual({
    mentionedParticipantIds: ['codex'],
    referenceParticipantIds: [],
    ambiguous: []
  })
  expect(attachmentRecipients(session, prompt).map((p) => p.id)).toEqual(['codex'])
  expect(displayCouncilPrompt(prompt)).toEqual({ text, files: ['@agy.txt'] })
})

const item = (id: string) => ({
  id,
  text: id,
  revision: 2,
  files: [],
  selection: { participants: session.participants, synthesizerId: session.synthesizerId }
})
it('serializes competing completions and a send-now cancellation without dropping the FIFO tail', async () => {
  let latest = turn({ id: 'original', councilId: session.id })
  const history: string[] = []
  let saved = session
  const queue = new CouncilFollowUps(
    'c1',
    {
      get: async () => ({ session: saved, turns: [latest], seq: 1 }),
      update: async (id, revision, config) => {
        if (latest.status === 'running' || saved.revision !== revision) {
          throw new Error('busy or stale')
        }
        return (saved = { ...saved, ...config, id, revision: revision + 1 })
      },
      cancel: async () => {
        latest = { ...latest, status: 'cancelled' }
        history.push('cancelled')
        void queue.resume()
        return latest
      },
      submit: async ({ prompt, idempotencyKey, revision }) => {
        if (revision !== saved.revision) {
          throw new Error('stale')
        }
        if (latest.status === 'running') {
          throw new Error('busy')
        }
        latest = turn({ id: idempotencyKey, prompt })
        history.push(prompt)
        return latest
      }
    },
    async (message) => message.text,
    () => {}
  )
  queue.add(item('first'))
  queue.add({ ...item('now'), selection: { ...item('now').selection, synthesizerId: 'codex' } })
  queue.add(item('now'))
  await queue.resume()
  expect(history).toEqual([])
  await queue.sendNow('now')
  expect(history).toEqual(['cancelled', 'now'])
  expect(saved.synthesizerId).toBe('codex')
  expect(queue.snapshot().items.map((i) => i.id)).toEqual(['first'])
  latest = { ...latest, status: 'partial' }
  await Promise.all([queue.resume(), queue.resume()])
  expect(history).toEqual(['cancelled', 'now', 'first'])
  expect(saved.synthesizerId).toBe('antigravity')
  expect(queue.snapshot().items).toEqual([])
})

it('pauses on uncertain admission and retries the same staged paths and idempotency key', async () => {
  const accepted = new Map<string, string>()
  let copies = 0
  const queue = new CouncilFollowUps(
    'c1',
    {
      get: async () => ({ session, turns: [], seq: 0 }),
      update: async () => session,
      cancel: async () => turn({ status: 'cancelled' }),
      submit: async ({ idempotencyKey, prompt }) => {
        const previous = accepted.get(idempotencyKey)
        if (!previous) {
          accepted.set(idempotencyKey, prompt)
          throw new Error('lost acknowledgement')
        }
        if (previous !== prompt) {
          throw new Error('conflict')
        }
        return turn({ prompt })
      }
    },
    async () => `path-${++copies}`,
    () => {}
  )
  queue.add(item('stable'))
  await queue.resume()
  await queue.resume()
  expect(queue.snapshot().failed).toBe('stable')
  await queue.sendNow('stable')
  expect([...accepted.entries()]).toEqual([['stable', 'path-1']])
  expect(queue.snapshot().items).toEqual([])
})
