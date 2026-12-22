import { Copy, PanelRightOpen } from 'lucide-react'
import { useCouncilCopy } from './use-council-copy'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { CouncilArtifactPreview } from './CouncilArtifactPreview'
import { useCouncilActions } from './CouncilWorkbench'

export function CouncilCodeBlock({
  code,
  preview,
  lines,
  language,
  artifactId
}: {
  code: string
  preview: string | null
  lines: number
  language: string
  artifactId: string
}) {
  const t = useTranslate()
  const copy = useCouncilCopy()
  const { showArtifact } = useCouncilActions()
  const block = (
    <pre className="scrollbar-sleek overflow-x-auto rounded-md bg-muted p-3">
      <code>{code}</code>
    </pre>
  )
  if (!preview && lines <= 12) {
    return block
  }
  const open = () => showArtifact(artifactId)
  return (
    <div data-council-artifact={artifactId} className="min-w-0 space-y-1.5">
      {preview && <CouncilArtifactPreview srcDoc={preview} onOpen={open} />}
      <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-muted/50 p-1">
        <Button
          size="xs"
          variant="ghost"
          className="max-w-full"
          onClick={() => showArtifact(artifactId, true)}
        >
          <PanelRightOpen />
          {language && <span className="max-w-20 truncate font-mono text-xs">{language}</span>}
          {t('council.showCode', 'View code ({{lines}} lines)', { lines })}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => void copy(code, true)}>
          <Copy />
          {t('council.copyCode', 'Copy code')}
        </Button>
      </div>
    </div>
  )
}
