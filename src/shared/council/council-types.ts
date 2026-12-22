import type { StructuredAgentId } from '../agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { HostRef } from '../execution-host/host-authority'

export const COUNCIL_ROLE_PRESETS = [
  {
    id: 'architect',
    labelZh: '架构师',
    labelEn: 'Architect',
    defaultInstruction: '分析系统边界、依赖和关键取舍，给出可演进的架构方案。'
  },
  {
    id: 'engineer',
    labelZh: '工程师',
    labelEn: 'Engineer',
    defaultInstruction: '评估实现成本、技术约束和边界情况，给出可验证的实施步骤。'
  },
  {
    id: 'product',
    labelZh: '产品设计',
    labelEn: 'Product designer',
    defaultInstruction: '从用户目标和实际使用场景出发，评估体验和验收标准。'
  },
  {
    id: 'risk-reviewer',
    labelZh: '风险审查',
    labelEn: 'Risk reviewer',
    defaultInstruction: '找出安全、可靠性和运维风险，说明影响及缓解办法。'
  },
  {
    id: 'devil-advocate',
    labelZh: '反方观点',
    labelEn: "Devil's advocate",
    defaultInstruction: '质疑关键假设，给出反例、替代方案和可能推翻结论的证据。'
  },
  {
    id: 'synthesizer',
    labelZh: '综合汇总',
    labelEn: 'Synthesizer',
    defaultInstruction: '权衡各方证据，整合可行建议，明确剩余分歧和下一步。'
  },
  { id: 'custom', labelZh: '自定义', labelEn: 'Custom', defaultInstruction: '' }
] as const

export type CouncilRolePresetId = (typeof COUNCIL_ROLE_PRESETS)[number]['id']
export type CouncilMode = 'discussion'
export type CouncilStage = 'drafting' | 'discussing' | 'reviewing' | 'synthesizing'
export type CouncilTurnStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'partial'
  | 'cancelled'
  | 'failed'
export type CouncilOutputStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

export type CouncilParticipant = {
  id: string
  handle: string
  displayName: string
  workspace: HostRef
  workspaceLabel?: string
  workspaceKind: 'git-worktree' | 'folder'
  agent: StructuredAgentId
  model?: string
  effort?: string
  role: { preset: CouncilRolePresetId; instruction: string }
  enabled: boolean
}

export type CouncilOutput = {
  id: string
  turnId: string
  participantId: string
  stage: CouncilStage
  targetIds: string[]
  content: string
  durationMs: number
  operationId: string
  status: CouncilOutputStatus
  error?: string
  createdAt: string
}

export type CouncilSession = {
  id: string
  title: string
  mode: CouncilMode
  participants: CouncilParticipant[]
  synthesizerId: string
  anonymousReview: boolean
  revision: number
  createdAt: string
  updatedAt: string
}

export type CouncilResolvedReference = Readonly<{
  participantId: string
  handle: string
  displayName: string
  outputId: string | null
  stage: CouncilStage | null
  content: string | null
  missing: boolean
}>

export type BlindProposalScore = {
  label: string
  meanScore: number | null
  validVoteCount: number
  expectedVoteCount: number
  flaws: string[]
  highlights: string[]
}

export type PublicBlindReviewSummary = {
  proposals: BlindProposalScore[]
  recommendations: string[]
  missingReviewerCount: number
}

export type CouncilTurn = {
  id: string
  councilId: string
  prompt: string
  status: CouncilTurnStatus
  currentStage: CouncilStage | null
  frozenParticipants: CouncilParticipant[]
  effectiveParticipantIds: string[]
  effectiveSynthesizerId: string
  mentionedParticipantIds: string[]
  references: CouncilResolvedReference[]
  anonymousReview: boolean
  outputs: CouncilOutput[]
  publicReviews: PublicBlindReviewSummary | null
  finalOutputId: string | null
  fallbackOutputId: string | null
  synthesisError?: string
  error?: string
  createdAt: string
  updatedAt: string
}
