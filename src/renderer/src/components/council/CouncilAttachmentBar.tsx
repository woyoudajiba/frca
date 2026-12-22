import { useEffect, useState } from 'react'
import { FileText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { formatFileSize } from '../../../../shared/text/format-bytes'

function FileChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const t = useTranslate()
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!file.type.startsWith('image/')) {
      return
    }
    const preview = URL.createObjectURL(file)
    setUrl(preview)
    return () => URL.revokeObjectURL(preview)
  }, [file])
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2 rounded-lg border bg-card p-1.5 text-card-foreground">
      {url ? (
        <img className="size-9 shrink-0 rounded-md object-cover" src={url} alt="" />
      ) : (
        <FileText className="size-4 shrink-0 text-muted-foreground" />
      )}
      <div className="min-w-0 text-xs">
        <p className="max-w-40 truncate" title={file.name}>
          {file.name}
        </p>
        <span className="text-muted-foreground">{formatFileSize(file.size)}</span>
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t('council.removeFile', 'Remove {{name}}', { name: file.name })}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  )
}

export function CouncilAttachmentBar({
  files,
  staged,
  removeStaged,
  onRemove
}: {
  staged: { name: string }[]
  removeStaged: (index: number) => void
  files: File[]
  onRemove: (index: number) => void
}) {
  const t = useTranslate()
  return (
    <div className="scrollbar-sleek flex max-h-28 flex-wrap gap-2 overflow-y-auto">
      {staged.map(({ name }, i) => (
        <div key={i} className="flex min-w-0 items-center gap-2 rounded-lg border p-1.5 text-xs">
          <FileText className="size-4 shrink-0" />
          <span className="truncate">{name}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('council.removeFile', 'Remove {{name}}', { name })}
            onClick={() => removeStaged(i)}
          >
            <X />
          </Button>
        </div>
      ))}
      {files.map((file, i) => (
        <FileChip
          key={`${i}-${file.name}-${file.lastModified}`}
          file={file}
          onRemove={() => onRemove(i)}
        />
      ))}
    </div>
  )
}
