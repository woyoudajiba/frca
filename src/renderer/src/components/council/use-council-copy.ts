import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'

export function useCouncilCopy() {
  const t = useTranslate()
  return async (text: string, code = false) => {
    try {
      await window.api.ui.writeClipboardText(text)
      toast.success(code ? t('council.copied', 'Code copied') : t('council.textCopied', 'Copied'))
    } catch {
      toast.error(
        code
          ? t('council.copyFailed', 'Could not copy code.')
          : t('council.textCopyFailed', 'Could not copy text.')
      )
    }
  }
}
