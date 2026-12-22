import { useTranslate } from '@/i18n/use-translate'
import type { PublicBlindReviewSummary } from '../../../../shared/council/council-types'
import { CouncilScoreTable, useProposalLabel } from './CouncilScoreTable'

function Notes({ title, items }: { title: string; items: string[] }) {
  if (!items.length) {
    return null
  }
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      <ul className="list-disc space-y-1 pl-4 text-sm wrap-anywhere">
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </div>
  )
}
export function CouncilReviewPanel({ review }: { review: PublicBlindReviewSummary }) {
  const t = useTranslate()
  const label = useProposalLabel()
  return (
    <div className="space-y-4 py-2">
      <CouncilScoreTable scores={review.proposals} />
      {review.missingReviewerCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('council.missing', 'Missing reviews: {{number}}. Missing votes are excluded.', {
            number: review.missingReviewerCount
          })}
        </p>
      )}
      {review.proposals.map(
        (p) =>
          (p.flaws.length > 0 || p.highlights.length > 0) && (
            <section className="space-y-3 border-t pt-3" key={p.label}>
              <h3 className="text-sm font-medium">{label(p.label)}</h3>
              <Notes title={t('council.flaws', 'Critical flaws')} items={p.flaws} />
              <Notes title={t('council.highlights', 'Highlights to adopt')} items={p.highlights} />
            </section>
          )
      )}
      <Notes
        title={t('council.recommendations', 'Recommendations')}
        items={review.recommendations}
      />
    </div>
  )
}
