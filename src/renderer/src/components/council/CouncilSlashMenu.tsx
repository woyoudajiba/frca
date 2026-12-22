import { useEffect, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function useSlashCommands() {
  const t = useTranslate()
  return [
    {
      label: t('council.slashPlan', 'review-plan'),
      prompt: t(
        'council.promptPlan',
        'Compare the proposed approaches against my goals and constraints. Challenge assumptions, identify trade-offs and recommend a plan with concrete next steps.'
      )
    },
    {
      label: t('council.slashWeb', 'web-prototype'),
      prompt: t(
        'council.promptWeb',
        'Build a responsive, interactive prototype in a single HTML file. Save it in the workspace, check the main interactions and link to the file in your reply.'
      )
    },
    {
      label: t('council.slashCode', 'code-review'),
      prompt: t(
        'council.promptCode',
        'Review the code for bugs, security risks, regressions and missing tests. Rank findings by severity and include locations, reproduction steps and fixes.'
      )
    },
    {
      label: t('council.slashCompare', 'compare'),
      prompt: t(
        'council.promptCompare',
        'Summarize the alternatives in a side-by-side table of benefits, drawbacks, cost and risk. Recommend one and explain when another option would be better.'
      )
    },
    {
      label: t('council.slashAsk', 'clarify-first'),
      prompt: t(
        'council.promptAsk',
        'Before building anything, ask me two to four concrete multiple-choice questions using the clarification cards. Wait for my answers before proceeding.'
      )
    }
  ]
}

type Command = ReturnType<typeof useSlashCommands>[number]

export function CouncilSlashMenu({
  items,
  index,
  onPick,
  id
}: {
  items: Command[]
  index: number
  onPick: (command: Command) => void
  id: string
}) {
  const t = useTranslate()
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menu.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <div className="absolute inset-x-0 bottom-full z-10 mb-2 rounded-lg border bg-popover p-1 text-popover-foreground shadow-floating">
      <p className="px-2 py-1 text-xs text-muted-foreground">
        {t('council.starters', 'Prompt starters')}
      </p>
      <div ref={menu} role="listbox" id={id} className="scrollbar-sleek max-h-60 overflow-y-auto">
        {items.map((item, i) => (
          <button
            key={item.label}
            id={`${id}-${i}`}
            role="option"
            type="button"
            tabIndex={-1}
            aria-selected={index === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              'block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
              index === i && 'bg-accent text-accent-foreground'
            )}
          >
            <span className="font-medium">/{item.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{item.prompt}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
