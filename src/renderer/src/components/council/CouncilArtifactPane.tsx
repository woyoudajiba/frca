import { CouncilImage } from './CouncilImage'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Copy,
  Download,
  File,
  FolderOpen,
  PanelsTopLeft,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Tabs, TabsList, TabsContent, TabsTrigger } from '@/components/ui/tabs'
import { NativeChatHighlightedCode } from '@/components/native-chat/markdown/code/NativeChatHighlightedCode'
import { useTranslate } from '@/i18n/use-translate'
import { downloadPreview } from './CouncilArtifactPreview'
import { sandboxDocument } from './council-artifact'
import type { CouncilArtifact } from './council-turn-artifacts'
import { readCouncilFile, openCouncilFile } from './council-workspace-file'
import { useCouncilCopy } from './use-council-copy'

function Contents({ item, source }: { item: CouncilArtifact; source?: boolean }) {
  const t = useTranslate()
  const copy = useCouncilCopy()
  const [file, setFile] = useState<string | null>()
  useEffect(() => {
    if (item.kind !== 'file') {
      return
    }
    const abort = new AbortController()
    void readCouncilFile(item.href, item.author, abort.signal)
      .catch(() => null)
      .then((value) => {
        if (!abort.signal.aborted) {
          setFile(value)
        }
      })
    return () => abort.abort()
  }, [item])
  if (item.kind === 'image') {
    return <CouncilImage item={item} />
  }
  const code = item.kind === 'file' ? file : item.code
  const preview =
    item.kind === 'code'
      ? item.preview
      : code && /^(?:html?|svg)$/i.test(item.language)
        ? sandboxDocument(code)
        : null
  const openFile = item.kind === 'file' && (
    <Button size="xs" variant="outline" onClick={() => openCouncilFile(item.href, item.author)}>
      <FolderOpen />
      {t('council.openFile', 'Open file')}
    </Button>
  )
  if (code === undefined) {
    return (
      <div className="grid flex-1 place-items-center">
        <LoadingSpinner className="size-4" />
      </div>
    )
  }
  if (code === null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center text-sm text-muted-foreground">
        {t('council.cannotPreview', 'This file cannot be previewed here.')}
        {openFile}
      </div>
    )
  }
  return (
    <Tabs
      defaultValue={preview && !source ? 'preview' : 'source'}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <TabsList variant="line" size="sm">
          {preview && (
            <TabsTrigger value="preview">{t('council.previewTab', 'Preview')}</TabsTrigger>
          )}
          <TabsTrigger value="source">{t('council.source', 'Source')}</TabsTrigger>
        </TabsList>
        <div className="flex flex-wrap items-center gap-1">
          {openFile}
          {preview && (
            <Button size="xs" variant="ghost" onClick={() => downloadPreview(preview)}>
              <Download />
              {t('council.downloadHtml', 'Download HTML')}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void copy(code, true)}>
            <Copy />
            {t('council.copyCode', 'Copy code')}
          </Button>
        </div>
      </div>
      {preview && (
        <TabsContent value="preview" className="min-h-0 flex-1">
          <iframe
            title={t('council.preview', 'Preview page')}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={preview}
            className="block h-full w-full bg-background"
          />
        </TabsContent>
      )}
      <TabsContent value="source" className="min-h-0 flex-1">
        <pre className="scrollbar-sleek h-full overflow-auto p-4 font-mono text-xs leading-relaxed">
          <code>
            {item.language ? (
              <NativeChatHighlightedCode code={code} language={item.language} />
            ) : (
              code
            )}
          </code>
        </pre>
      </TabsContent>
    </Tabs>
  )
}

export function CouncilArtifactPane({
  items,
  selected,
  source,
  revision,
  onSelect,
  onClose
}: {
  items: CouncilArtifact[]
  selected?: string
  source?: boolean
  revision?: number
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const t = useTranslate()
  const active = items.find((item) => item.id === selected) ?? items.at(-1)
  const index = active ? items.indexOf(active) : -1
  const marker = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    marker.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [active?.id])
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <PanelsTopLeft className="size-4 text-muted-foreground" />
        <h2 className="flex-1 text-sm font-semibold">{t('council.artifacts', 'Deliverables')}</h2>
        {items.length > 1 && active && (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={index === 0}
              aria-label={t('council.previousArtifact', 'Previous deliverable')}
              onClick={() => onSelect(items[index - 1].id)}
            >
              <ChevronLeft />
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
              {index + 1} / {items.length}
            </span>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={index === items.length - 1}
              aria-label={t('council.nextArtifact', 'Next deliverable')}
              onClick={() => onSelect(items[index + 1].id)}
            >
              <ChevronRight />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('council.closePane', 'Close panel')}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      {active ? (
        <>
          <div className="scrollbar-sleek flex shrink-0 gap-1.5 overflow-x-auto border-b p-2">
            {items.map((item, i) => {
              const current = item.id === active.id
              const label =
                item.kind !== 'code'
                  ? item.name
                  : item.language.toUpperCase() || t('council.source', 'Source')
              return (
                <Button
                  key={item.id}
                  ref={current ? marker : undefined}
                  size="pill"
                  variant={current ? 'secondary-pill' : 'ghost-muted'}
                  aria-pressed={current}
                  title={item.kind === 'file' ? item.href : label}
                  onClick={() => onSelect(item.id)}
                >
                  {item.kind !== 'code' ? <File /> : <CodeXml />}
                  <span className="max-w-48 truncate">
                    {i + 1} · {label} · @{item.author.handle}
                  </span>
                </Button>
              )
            })}
          </div>
          <Contents key={`${active.id}:${revision}`} item={active} source={source} />
        </>
      ) : (
        <p className="m-auto p-6 text-center text-sm text-muted-foreground">
          {t('council.emptyPane', 'Web pages, code and linked files will appear here.')}
        </p>
      )}
    </div>
  )
}

export function CouncilPaneResize({
  width,
  max,
  onResize
}: {
  width: number
  max: number
  onResize: (value: number) => void
}) {
  const t = useTranslate()
  const start = useRef({ x: 0, width: 0 })
  const resize = (value: number) => onResize(Math.max(320, Math.min(max, value)))
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('council.resize', 'Resize deliverables panel')}
      tabIndex={0}
      aria-valuenow={width}
      aria-valuemin={320}
      aria-valuemax={max}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-border focus-visible:bg-border"
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.preventDefault()
          start.current = { x: e.clientX, width }
          e.currentTarget.setPointerCapture(e.pointerId)
        }
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          resize(start.current.width + start.current.x - e.clientX)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          resize(width + (e.key === 'ArrowLeft' ? 24 : -24))
        }
      }}
    />
  )
}
