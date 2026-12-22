import { expect, it } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { makeTestBot } from '../../../shared/bots/bot.test-fixture'
import { botStructuredSessionWiring } from '../../bots/bot-structured-session-wiring'
import { localBotHomeFilesystem } from '../../bots/bot-home'
import { createBotMemoryRecord } from '../../bots/bot-memory-record'
import { composeStructuredLaunch } from '../agent-session/launch/structured-agent-launch-composition'
import { structuredAgentRuntimeMetadata } from '../agent-session/installation/structured-agent-runtime-metadata'
import { assertCouncilProvider, assertCouncilLocation } from './council-session-policy'
import { CouncilParticipantStartParams } from '../../../shared/rpc-contract/council-params'
import { reserveCouncilOperation } from '../orchestration/db/council/council-operation-store'
import { COUNCIL_SCHEMA_SQL } from '../orchestration/db/council/council-schema'
import Database from '../../sqlite/sync-database'

const request = CouncilParticipantStartParams.parse({
  operationId: 'cc9375f8-08ea-4082-8b3f-56cb73ce3dc9',
  councilId: 'c1',
  turnId: 't1',
  participantId: 'alice',
  agent: 'claude',
  workspaceId: 'folder:docs',
  workspaceKind: 'folder',
  stage: 'reviewing',
  prompt: 'Review.'
})

function sessionPolicies() {
  const noop = () => {}
  return botStructuredSessionWiring({
    store: () => ({ getRepos: () => [] }),
    bots: {
      endFirstRun: async () => {},
      memory: createBotMemoryRecord(localBotHomeFilesystem),
      setHome: async () => makeTestBot()
    },
    chats: {
      sourcesAfter: async () => ({ places: [], urls: [] }),
      latestTurn: async () => [],
      turnRanSince: async () => false
    },
    work: { turnNote: async () => null, handedOver: noop, turnEnded: noop },
    lookAround: {
      botOfLook: (id) => (id === 'look' ? 'bot' : null),
      botOfTidyUp: (id) => (id === 'tidy' ? 'bot' : null),
      lookTurnIsQuiet: () => false
    },
    turnReplied: noop
  }).readOnlySession
}

it('keeps the bot restrictions specific to their own sessions', () => {
  const readOnly = sessionPolicies()
  expect(readOnly('look')).toBe('look-around')
  expect(readOnly('tidy')).toBe('reply-only')
  expect(readOnly('council-session')).toBeNull()
})

it.each(['claude', 'codex', 'antigravity', 'gemini', 'dsh', 'pi'])(
  'launches a reserved %s session in the workspace with the host permission choice',
  async (agent) => {
    assertCouncilProvider(agent)
    const definition = structuredAgentRuntimeMetadata(agent)?.definition
    if (!definition?.accountHomeVariable) {
      throw new Error('Expected a directory account')
    }
    const db = new Database(':memory:')
    db.exec(COUNCIL_SCHEMA_SQL)
    const { operation } = reserveCouncilOperation(db, { ...request, agent }, 'owner', 'local')
    db.close()
    const sessionId = operation.sessionId
    if (!sessionId) {
      throw new Error('Missing Council session')
    }
    const record = {
      ...agentSessionRecordFixture(
        agentSessionLeaseFixture({ sessionId, provenHandleLinkId: null })
      ),
      provider: agent,
      providerHandleChain: [],
      accountHome: { variable: definition.accountHomeVariable, path: '/account' }
    }
    const launch = composeStructuredLaunch(
      definition,
      {
        readOnlySession: sessionPolicies(),
        store: {
          selectWritableRecord: () => ({ kind: 'writable', record }),
          requireWritableRecord: () => record,
          pinLaunchDirectory: async () => record
        },
        resolveWorkspacePath: async () => '/workspace',
        resolveBaseEnvironment: async () => ({}),
        resolveAgentEnvironment: async () => ({})
      },
      async ({ readOnly, toolFree, permissionMode }) => ({
        launch: { readOnly, toolFree, permissionMode },
        env: {},
        inheritedEnvToDelete: []
      })
    )
    const result = await launch({
      identity: {
        sessionId,
        agent,
        workspaceId: record.location.workspaceId,
        hostId: 'local',
        providerHandle: null
      },
      spawnToken: 'spawn-owner',
      permissionMode: agent === 'claude' ? 'accept-edits' : 'ask'
    })
    expect(result).toMatchObject({
      cwd: '/workspace',
      readOnly: null,
      toolFree: false,
      permissionMode: agent === 'claude' ? 'accept-edits' : 'ask'
    })
  }
)

it('rejects unknown providers, location substitutions and caller-supplied permissions', () => {
  expect(() => assertCouncilProvider('unknown')).toThrow('council_provider_unsupported')
  const location = {
    workspaceKind: 'folder',
    workspaceId: 'folder:docs',
    executionHostId: 'local',
    wslDistro: null
  } as const
  expect(() => assertCouncilLocation(request, location)).not.toThrow()
  expect(() =>
    assertCouncilLocation(request, { ...location, executionHostId: 'ssh:other' })
  ).toThrow()
  expect(() =>
    assertCouncilLocation(request, { ...location, workspaceId: 'folder:other' })
  ).toThrow()
  expect(() =>
    assertCouncilLocation(request, { ...location, workspaceKind: 'git-worktree' })
  ).toThrow('council_workspace_mismatch')
  expect(() => assertCouncilLocation(request, { ...location, wslDistro: 'Ubuntu' })).toThrow(
    'council_workspace_mismatch'
  )
  expect(
    CouncilParticipantStartParams.safeParse({ ...request, permissionMode: 'full-access' }).success
  ).toBe(false)
})
