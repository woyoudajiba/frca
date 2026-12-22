import type { CouncilTurn } from '../../../../shared/council/council-types'
import { COUNCIL_AGENT_ALIASES } from '../../../../shared/council/council-participant-identity'
import { resolveCouncilReferences } from '../../../../shared/council/council-reference-resolution'
import { useEffect, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  CouncilParticipant,
  CouncilResolvedReference
} from '../../../../shared/council/council-types'
import { useParticipantLocation } from './CouncilSelect'

export type Suggestion = { participant: CouncilParticipant; quote?: CouncilResolvedReference }

export function CouncilMentionMenu({
  items,
  index,
  onPick,
  id,
  quote
}: {
  items: Suggestion[]
  index: number
  onPick: (item: Suggestion) => void
  id: string
  quote: boolean
}) {
  const t = useTranslate()
  const location = useParticipantLocation()
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menu.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <div className="absolute inset-x-0 bottom-full z-10 mb-2 rounded-lg border bg-popover p-1 text-popover-foreground shadow-floating">
      <p className="px-2 py-1 text-xs text-muted-foreground">
        {quote
          ? t('council.quote', 'Quote latest output')
          : t('council.mention', 'Choose who answers')}
      </p>
      <div ref={menu} role="listbox" id={id} className="scrollbar-sleek max-h-44 overflow-y-auto">
        {items.map((item, i) => (
          <button
            type="button"
            key={item.participant.id}
            id={`${id}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              'block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
              i === index && 'bg-accent text-accent-foreground'
            )}
          >
            <span className="block truncate">
              {quote ? '@@' : '@'}
              {item.participant.handle} · {item.participant.displayName}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {quote
                ? (item.quote?.content ?? t('council.noQuote', 'No prior answer'))
                : location(item.participant)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function mentionSuggestions(
  text: string,
  caret: number | null,
  participants: CouncilParticipant[],
  turns: CouncilTurn[]
) {
  const match =
    caret === null
      ? null
      : text.slice(0, caret).match(/(?<![a-z0-9_.+@/\\-])(@@?)([\w\p{Script=Han}-]*)$/iu)
  const quote = match?.[1] === '@@'
  const query = match?.[2].toLowerCase() ?? ''
  const candidates = match
    ? participants.filter((p) => {
        const aliases = COUNCIL_AGENT_ALIASES.find((names) => names.includes(p.agent)) ?? []
        return [p.handle, ...aliases].some((name) => name.toLowerCase().startsWith(query))
      })
    : []
  const quotes = quote
    ? resolveCouncilReferences(
        candidates.map((p) => p.id),
        turns,
        participants
      )
    : []
  const items = candidates.map((participant, i) => ({ participant, quote: quotes[i] }))
  return { items, quote, match }
}
