import { isAgentLaunchResult } from '../../../shared/agent-launch/contracts/agent-launch-intent'
import {
  AGENT_LAUNCH_SURFACE_RUNTIME_CAPABILITY,
  AGENT_LAUNCH_DRAFT_PROMPT_RUNTIME_CAPABILITY,
  AGENT_LAUNCH_REPLAY_RUNTIME_CAPABILITY
} from '../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import { RUNTIME_CAPABILITIES } from '../../../shared/remote-runtime/protocol/protocol-version'
import { AgentLaunch } from '../../../shared/rpc-contract/agent-launch/agent-launch-params'
import type {
  CouncilHandoff,
  CouncilHandoffResult
} from '../../../shared/rpc-contract/council-params'
import type { RpcContext } from '../rpc/core'
import { readCouncilTurn } from '../orchestration/db/council/council-turn-store'
import type { CouncilDb } from '../orchestration/db/council/council-schema'
import {
  checkedCouncilPeer,
  callCouncilPeer,
  assertCouncilPeerForTurn
} from './council-remote-executor'

const required = [
  AGENT_LAUNCH_SURFACE_RUNTIME_CAPABILITY,
  AGENT_LAUNCH_DRAFT_PROMPT_RUNTIME_CAPABILITY,
  AGENT_LAUNCH_REPLAY_RUNTIME_CAPABILITY
]

export async function councilHandoff(
  db: CouncilDb,
  ctx: RpcContext,
  input: CouncilHandoff
): Promise<CouncilHandoffResult> {
  const turn = readCouncilTurn(db, input.councilId, input.turnId)
  const target = turn.frozenParticipants.find((p) => p.id === input.participantId)
  const answer = turn.outputs.find((o) => o.id === (turn.finalOutputId ?? turn.fallbackOutputId))
  if (
    !target ||
    target.workspace.authority.at !== 'local' ||
    !answer ||
    answer.status !== 'completed' ||
    !['completed', 'partial'].includes(turn.status)
  ) {
    throw new Error('council_handoff_unavailable')
  }
  const params = AgentLaunch.parse({
    operationId: input.operationId,
    agent: target.agent,
    surface: 'chat',
    target: { kind: 'existing', worktree: `id:${target.workspace.id}` },
    chatOptions: {
      permissionMode: 'ask',
      ...(target.model ? { model: target.model } : {}),
      ...(target.effort ? { effort: target.effort } : {})
    },
    prompt: { text: answer.content, delivery: 'draft' }
  })
  const { endpoint } = target.workspace.authority
  let result: unknown
  if (endpoint.kind === 'environment') {
    const peer = await checkedCouncilPeer(ctx.runtime, endpoint.environmentId, required, ctx.signal)
    assertCouncilPeerForTurn(db, turn.councilId, turn.id, peer)
    result = await callCouncilPeer(ctx.runtime, peer, 'agent.launch', params, ctx.signal)
  } else {
    if (!required.every((c) => RUNTIME_CAPABILITIES.includes(c))) {
      throw new Error('council_handoff_unsupported')
    }
    const { launchAgentOnHost } = await import('../rpc/methods/agent-launch/agent-launch')
    result = await launchAgentOnHost(params, ctx)
  }
  if (
    !isAgentLaunchResult(result) ||
    result.outcome.kind !== 'structured' ||
    result.worktreeId !== target.workspace.id ||
    result.prompt?.delivery !== 'draft' ||
    result.prompt.outcome !== 'not-delivered'
  ) {
    throw new Error('council_handoff_unconfirmed')
  }
  return { operationId: input.operationId, draft: answer.content, launch: result }
}
