import { Download, FileCode, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilTurn } from '../../../../shared/council/council-types'
import { exportCouncilMeeting } from './council-export'
import { downloadCouncilBlob } from './CouncilArtifactPreview'

export function CouncilExportMenu({ title, turns }: { title?: string; turns: CouncilTurn[] }) {
  const t = useTranslate()
  if (!turns.length) {
    return null
  }
  function download(format: 'md' | 'html') {
    const text = exportCouncilMeeting(
      title || t('council.name', 'Multi-Model Council'),
      turns,
      format,
      {
        question: t('council.question', 'Meeting question'),
        final: t('council.exportFinal', 'Final answer'),
        fallback: t('council.exportFallback', 'Fallback draft'),
        drafts: t('council.roundOne', 'Round 1 · Model drafts'),
        discussion: t('council.roundTwo', 'Round 2 · Direct replies to each other'),
        missing: t('council.exportPending', 'No final answer')
      }
    )
    downloadCouncilBlob(
      new Blob([text], {
        type: format === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'
      }),
      `council-${new Date().toISOString().slice(0, 10)}.${format}`
    )
  }
  const label = t('council.export', 'Export meeting')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" title={label} aria-label={label}>
          <Download />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => download('md')}>
          <FileText />
          {t('council.exportMarkdown', 'Export Markdown')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => download('html')}>
          <FileCode />
          {t('council.exportHtml', 'Export HTML')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
