import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { CouncilClarification } from '../../../../shared/council/council-clarification'
import { formatCouncilNames } from './council-participant-label'

type Answer = { selected: string[]; extra: string }

export function CouncilClarificationCard({
  card,
  disabled,
  onConfirm
}: {
  card: CouncilClarification
  disabled: boolean
  onConfirm?: (summary: string) => Promise<boolean>
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [answers, setAnswers] = useState<Answer[]>(() =>
    card.questions.map(() => ({ selected: [], extra: '' }))
  )
  const [sent, setSent] = useState(false)
  const active = !!onConfirm && !sent
  const count = answers.filter(({ selected, extra }) => selected.length || extra.trim()).length
  function update(index: number, patch: Partial<Answer>) {
    setAnswers((previous) =>
      previous.map((item, i) => (i === index ? { ...item, ...patch } : item))
    )
  }
  async function confirm() {
    if (!onConfirm || disabled || sent || count !== card.questions.length) {
      return
    }
    const lines = card.questions.map(({ question }, i) => {
      const { selected, extra } = answers[i]
      const choices = formatCouncilNames([...selected, extra.trim()].filter(Boolean), locale)
      return `- ${question} — ${choices}`
    })
    // Model-authored options must never redirect a turn via @ or @@.
    const summary = [t('council.confirmed', 'My choices'), ...lines]
      .join('\n')
      .replace(/(?<![\w.])@/g, '＠')
    if (await onConfirm(summary)) {
      setSent(true)
    }
  }

  return (
    <Collapsible defaultOpen={active}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="group max-w-full">
          <ChevronDown className="group-data-[state=closed]:-rotate-90" />
          <span className="truncate">
            {card.title || t('council.choose', 'Choose how to proceed')}
          </span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-4 pt-3">
          {card.questions.map(({ id, question, options, multi }, i) => {
            const { selected, extra } = answers[i]
            return (
              <fieldset key={id} disabled={disabled || !active} className="min-w-0 space-y-2">
                <legend className="mb-2 text-sm font-medium wrap-anywhere">
                  {question}{' '}
                  <span className="text-xs font-normal text-muted-foreground">
                    {multi ? t('council.multi', 'Select any') : t('council.single', 'Choose one')}
                  </span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {options.map((option) => {
                    const picked = selected.includes(option)
                    return (
                      <Button
                        key={option}
                        variant={picked ? 'secondary-pill' : 'outline'}
                        size="pill"
                        aria-pressed={picked}
                        className="max-w-full"
                        title={option}
                        onClick={() =>
                          update(i, {
                            selected: picked
                              ? selected.filter((s) => s !== option)
                              : multi
                                ? [...selected, option]
                                : [option]
                          })
                        }
                      >
                        {picked && <Check />}
                        <span className="truncate">{option}</span>
                      </Button>
                    )
                  })}
                </div>
                {active && (
                  <Input
                    value={extra}
                    maxLength={1000}
                    aria-label={t('council.extraFor', 'Additional details for {{question}}', {
                      question
                    })}
                    placeholder={t('council.extra', 'Other details (optional)')}
                    onChange={(event) => update(i, { extra: event.target.value })}
                  />
                )}
              </fieldset>
            )
          })}
          {active && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground" role="status">
                {t('council.answered', '{{answered}} of {{total}} answered', {
                  answered: count,
                  total: card.questions.length
                })}
              </span>
              <Button
                size="sm"
                disabled={disabled || count !== card.questions.length}
                onClick={() => void confirm()}
              >
                <Check />
                {t('council.continue', 'Confirm and continue')}
              </Button>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
