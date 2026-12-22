import type {
  CouncilOutput,
  CouncilSession,
  CouncilStage,
  CouncilTurn,
  PublicBlindReviewSummary
} from './council-types'

export type CouncilEvent =
  | { type: 'snapshot'; session: CouncilSession; turns: CouncilTurn[] }
  | { type: 'stage-started'; stage: CouncilStage }
  | { type: 'participant-started'; stage: CouncilStage; participantId: string }
  | {
      type: 'participant-progress'
      participantId: string
      stage: CouncilStage
      textPreview?: string
      toolLabel?: string
    }
  | { type: 'output-ready'; output: CouncilOutput }
  | { type: 'review-completed'; summary: PublicBlindReviewSummary }
  | { type: 'participant-failed'; stage: CouncilStage; participantId: string; error: string }
  | { type: 'turn-completed'; turn: CouncilTurn }
  | { type: 'turn-cancelled' }

export type CouncilEventEnvelope = {
  councilId: string
  turnId: string
  seq: number
  revision: number
  timestamp: string
  event: CouncilEvent
}
