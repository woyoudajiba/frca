import { useSvgObjectUrl } from '@/components/editor/document-images/use-svg-object-url'
import { readLocalImagePreview } from '@/components/editor/document-images/local-image-src-reader'
import { decodeSvgBase64 } from '../../../../shared/file-preview/svg-document'
import { useEffect, useState } from 'react'
import { Download, FolderOpen, ImageOff, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useLocalImageSrcResult } from '@/components/editor/document-images/useLocalImageSrc'
import { localImagePathToSrc } from '@/components/editor/document-images/local-image-src-path'
import { NativeChatRemoteImageGate } from '@/components/native-chat/media/images/NativeChatRemoteImageGate'
import { classifyRemoteChatImageUrl } from '../../../../shared/native-chat/media/remote-chat-image-url'
import { chatImageAccess } from '@/lib/files/access/local-file-access'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { downloadRuntimeFile } from '@/runtime/files/reads/runtime-file-read-client'
import { downloadCouncilBlob } from './CouncilArtifactPreview'
import { openCouncilFile, resolveCouncilFile } from './council-workspace-file'
import type { CouncilArtifact } from './council-turn-artifacts'

type ImageItem = Extract<CouncilArtifact, { kind: 'image' }>
type LocalFile = Awaited<ReturnType<typeof resolveCouncilFile>>
type Props = { item: ImageItem; onOpen?: () => void }
const access = chatImageAccess()

function Picture({
  item,
  onOpen,
  src,
  loading,
  file
}: Props & { src?: string; loading?: boolean; file?: LocalFile }) {
  const t = useTranslate()
  const [failed, fail] = useState(false)
  const [saving, save] = useState(false)
  const label = item.alt || item.name
  async function download() {
    save(true)
    try {
      if (file) {
        await downloadRuntimeFile(file.owner, file.path, item.name)
      } else if (item.remote && src) {
        const response = await fetch(src, {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal: AbortSignal.timeout(20000)
        })
        const blob = await response.blob()
        const format = /^image\/(png|jpeg|webp|gif|svg\+xml)$/.exec(blob.type)?.[1]
        if (!response.ok || !format) {
          throw new Error('invalid_image')
        }
        downloadCouncilBlob(blob, `council.${format === 'svg+xml' ? 'svg' : format}`)
      }
    } catch {
      toast.error(t('council.imageDownloadError', 'Could not download this image.'))
    } finally {
      save(false)
    }
  }
  const picture = loading ? (
    <LoadingSpinner className="size-4" />
  ) : src && !failed ? (
    <img
      src={src}
      alt={label}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => fail(true)}
      className={onOpen ? 'max-h-44 max-w-full rounded-md object-contain' : 'max-w-none'}
    />
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <ImageOff className="size-4" />
      {t('council.cannotPreview', 'This file cannot be previewed here.')}
    </span>
  )
  if (onOpen) {
    return (
      <button
        type="button"
        data-council-artifact={item.id}
        onClick={onOpen}
        className="my-1 inline-flex max-w-full flex-col items-center gap-1.5 rounded-lg border bg-card p-2 align-middle hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {picture}
        <span className="max-w-full truncate text-xs text-muted-foreground">{label}</span>
      </button>
    )
  }
  return (
    <>
      <div className="flex flex-wrap justify-end gap-1 border-b p-2">
        {item.remote ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() => openAppHttpLink(item.href, { worktreeId: item.author.workspace.id })}
          >
            <ExternalLink />
            {t('council.openBrowser', 'Open in browser')}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="outline"
            onClick={() => openCouncilFile(item.href, item.author)}
          >
            <FolderOpen />
            {t('council.openFile', 'Open file')}
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost"
          disabled={saving || !src || failed}
          onClick={() => void download()}
        >
          <Download />
          {t('council.downloadImage', 'Download image')}
        </Button>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-auto p-3">
        <div className="flex min-h-full w-max min-w-full items-center justify-center">
          {picture}
        </div>
      </div>
    </>
  )
}

function WorkspacePicture({ item, onOpen }: Props) {
  const [file, setFile] = useState<LocalFile>()
  const [markup, setMarkup] = useState<string | null>(null)
  const svgUrl = useSvgObjectUrl(markup)
  const svg = item.language === 'svg'
  useEffect(() => {
    const abort = new AbortController()
    void resolveCouncilFile(item.href, item.author, abort.signal)
      .then(async (resolved) => {
        if (resolved && svg && !abort.signal.aborted) {
          const result = await readLocalImagePreview(
            resolved.path,
            undefined,
            resolved.owner,
            access
          )
          const source = result.binaryBytes
            ? new TextDecoder().decode(result.binaryBytes)
            : result.isBinary
              ? decodeSvgBase64(result.content)
              : result.content
          if (!abort.signal.aborted && source && source.length <= 2_000_000) {
            setMarkup(source)
          }
        }
        return resolved
      })
      .catch(() => null)
      .then((value) => {
        if (!abort.signal.aborted) {
          setFile(value)
        }
      })
    return () => abort.abort()
  }, [item, svg])
  const { src, status } = useLocalImageSrcResult(
    file && !svg ? localImagePathToSrc(file.path) : undefined,
    file?.path ?? '',
    undefined,
    file?.owner ?? null,
    access
  )
  return (
    <Picture
      item={item}
      file={file}
      onOpen={onOpen}
      src={svg ? (svgUrl ?? undefined) : file ? src : undefined}
      loading={file === undefined || (!svg && !!file && status === 'loading')}
    />
  )
}

export function CouncilImage({ item, onOpen }: Props) {
  const remote = item.remote ? classifyRemoteChatImageUrl(item.href) : null
  if (remote) {
    return (
      <NativeChatRemoteImageGate
        remote={remote}
        alt={item.alt}
        renderLoaded={() => <Picture item={item} onOpen={onOpen} src={remote.url} />}
      />
    )
  }
  return <WorkspacePicture item={item} onOpen={onOpen} />
}
