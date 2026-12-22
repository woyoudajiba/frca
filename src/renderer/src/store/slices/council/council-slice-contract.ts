import type { CouncilEventEnvelope } from '../../../../../shared/council/council-events'
import type { CouncilSession, CouncilTurn } from '../../../../../shared/council/council-types'

export type CouncilTurnView = CouncilTurn & {
  live?: Record<string, { status: 'running' | 'failed'; error?: string }>
}
export type CouncilProgress = Pick<
  Extract<CouncilEventEnvelope['event'], { type: 'participant-progress' }>,
  'textPreview' | 'toolLabel'
>

export function progressKey(
  councilId: string,
  turnId: string,
  stage: string,
  participantId: string
) {
  return `${councilKey(councilId)}:${turnId}:${stage}:${participantId}`
}

export type CouncilState = {
  councilProgressByKey: Record<string, CouncilProgress>
  councilsByKey: Record<string, CouncilSession>
  councilTurnsByKey: Record<string, CouncilTurnView>
  councilTurnKeys: Record<string, string[]>
  councilSequences: Record<string, number>
  councilOrder: string[]
  pinnedCouncilIds: string[]
  activeCouncilKey: string | null
  councilLoading: boolean
  councilError: 'history' | 'connection' | null
}

export type CouncilSlice = CouncilState & {
  controlCouncilParticipant: (
    turn: CouncilTurn,
    output: CouncilTurn['outputs'][number],
    action: 'cancel' | 'retry'
  ) => Promise<void>
  renameCouncil: (id: string, title: string) => Promise<void>
  deleteCouncil: (id: string) => Promise<void>
  toggleCouncilPin: (id: string) => void
  setCouncilList: (sessions: CouncilSession[]) => void
  selectCouncil: (key: string | null) => void
  councilSaved: (session: CouncilSession) => void
  setCouncilLoading: (loading: boolean) => void
  setCouncilError: (error: CouncilState['councilError']) => void
  applyCouncilEvent: (frame: CouncilEventEnvelope) => void
}

export function councilKey(id: string): string {
  return `local:${id}`
}
