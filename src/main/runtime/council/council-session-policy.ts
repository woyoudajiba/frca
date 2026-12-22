import type { AgentSessionExecutionLocation } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { CouncilParticipantRequest } from '../../../shared/rpc-contract/council-params'
import { structuredAgentRuntimeMetadata } from '../agent-session/installation/structured-agent-runtime-metadata'

export function assertCouncilProvider(agent: string): void {
  if (!structuredAgentRuntimeMetadata(agent)) {
    throw new Error('council_provider_unsupported')
  }
}

export function assertCouncilLocation(
  request: CouncilParticipantRequest,
  location: AgentSessionExecutionLocation
): void {
  if (
    location.executionHostId !== 'local' ||
    location.wslDistro !== null ||
    location.workspaceId !== request.workspaceId ||
    location.workspaceKind !== request.workspaceKind
  ) {
    throw new Error('council_workspace_mismatch')
  }
}
