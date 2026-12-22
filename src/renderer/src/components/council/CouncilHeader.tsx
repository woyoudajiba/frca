import { CouncilWorkspacePicker } from './CouncilWorkspacePicker'
import type { CouncilTurn } from '../../../../shared/council/council-types'
import { CouncilExportMenu } from './CouncilExportMenu'
import { CouncilSetupButton } from './CouncilSetupDialog'
import { ArrowLeft, Plus, SlidersHorizontal, PanelLeft, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { Badge } from '@/components/ui/badge'
import type { CouncilNavigation } from './CouncilWorkbench'

export function CouncilHeader({
  title,
  turns,
  locked,
  onManage,
  onNew,
  showSessions,
  toggleSessions,
  showPane,
  togglePane,
  artifactCount
}: CouncilNavigation & {
  title?: string
  turns: CouncilTurn[]
  locked: boolean
  onManage: () => void
  showPane: boolean
  togglePane: () => void
  artifactCount: number
}) {
  const t = useTranslate()
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-1 border-b px-2 py-3 @xl:gap-2 @xl:px-4">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t('council.back', 'Back')}
        onClick={appStoreActions.closeCouncilPage}
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-pressed={showSessions}
        aria-label={t('council.history', 'History')}
        title={t('council.history', 'History')}
        onClick={toggleSessions}
      >
        <PanelLeft />
      </Button>
      <h1 className="min-w-0 flex-1 truncate text-sm font-semibold" title={title}>
        {title || t('council.name', 'Multi-Model Council')}
      </h1>

      <CouncilWorkspacePicker locked={locked} />
      <CouncilExportMenu title={title} turns={turns} />
      <CouncilSetupButton />
      <Button variant="ghost" size="sm" onClick={onManage} disabled={locked}>
        <SlidersHorizontal />
        <span className="sr-only @md:not-sr-only">{t('council.advanced', 'Advanced')}</span>
      </Button>
      {!showSessions && (
        <Button variant="outline" size="sm" onClick={onNew}>
          <Plus />
          <span className="sr-only @sm:not-sr-only">{t('council.new', 'New meeting')}</span>
        </Button>
      )}
      <Button
        variant={showPane ? 'secondary' : 'ghost'}
        size="sm"
        aria-pressed={showPane}
        aria-label={t('council.artifacts', 'Deliverables')}
        title={t('council.artifacts', 'Deliverables')}
        onClick={togglePane}
      >
        <PanelRight />
        <span className="hidden @xl:inline">{t('council.artifacts', 'Deliverables')}</span>
        {artifactCount > 0 && <Badge variant="outline">{artifactCount}</Badge>}
      </Button>
    </header>
  )
}
