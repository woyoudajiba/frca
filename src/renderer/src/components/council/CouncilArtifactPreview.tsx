import { Download, PanelsTopLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function downloadPreview(srcDoc: string) {
  // Keep the downloaded page in the same opaque-origin sandbox as the inline preview.
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  frame.srcdoc = srcDoc
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
  const blob = new Blob(['<!doctype html><meta charset="utf-8">', frame.outerHTML], {
    type: 'text/html;charset=utf-8'
  })
  downloadCouncilBlob(blob, 'council-preview.html')
}

export function downloadCouncilBlob(blob: Blob, fileName: string) {
  const link = document.createElement('a')
  link.download = fileName
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function CouncilArtifactPreview({ srcDoc, onOpen }: { srcDoc: string; onOpen: () => void }) {
  const t = useTranslate()
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border p-1">
      <Button variant="ghost" size="sm" className="flex-1 justify-start" onClick={onOpen}>
        <PanelsTopLeft />
        {t('council.preview', 'Preview page')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => downloadPreview(srcDoc)}>
        <Download />
        {t('council.downloadHtml', 'Download HTML')}
      </Button>
    </div>
  )
}
