import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type { BlindProposalScore } from '../../../../shared/council/council-types'

export function useProposalLabel() {
  const t = useTranslate()
  return (label: string) =>
    t('council.proposal', 'Proposal {{label}}', { label: label.replace(/^方案 /, '') })
}

export function CouncilScoreTable({ scores }: { scores: BlindProposalScore[] }) {
  const t = useTranslate()
  const label = useProposalLabel()
  const locale = useIntlLocale()
  return (
    <table className="w-full text-left text-sm tabular-nums">
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th className="py-2 font-medium">{t('council.proposals', 'Proposals')}</th>
          <th className="text-right font-medium">{t('council.mean', 'Mean score')}</th>
          <th className="text-right font-medium">{t('council.votes', 'Valid votes')}</th>
        </tr>
      </thead>
      <tbody>
        {scores.map((p) => (
          <tr key={p.label} className="border-t">
            <td className="py-2">{label(p.label)}</td>
            <td className="text-right font-medium">
              {p.meanScore === null
                ? '—'
                : p.meanScore.toLocaleString(locale, { minimumFractionDigits: 1 })}
            </td>
            <td className="text-right">
              {p.validVoteCount} / {p.expectedVoteCount}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
