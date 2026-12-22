import { useEffect, useState } from 'react'
import { ClipboardCopy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { councilClient } from '@/runtime/council/council-client'
import type { CouncilDiagnostics } from '../../../../shared/rpc-contract/council-params'
import { councilProviderName, type SetupStatus } from './council-setup'
import { useMeetingSetup } from './use-council-setup'
import { useCouncilCopy } from './use-council-copy'

export function CouncilDiagnosticsBar({
  councilId,
  statuses
}: {
  councilId?: string
  statuses: Record<SetupStatus, string>
}) {
  const t = useTranslate()
  const copy = useCouncilCopy()
  const { rows } = useMeetingSetup()
  const [source, setSource] = useState<CouncilDiagnostics['updateSource']>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!councilId) {
      return
    }
    let active = true
    void councilClient
      .getDiagnostics(councilId)
      .then((result) => {
        if (active) {
          setSource(result.updateSource)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [councilId])
  const sourceLabel = (value?: CouncilDiagnostics['updateSource']) =>
    value === 'disabled'
      ? t('council.noFeed', 'No update feed configured. Official Orca updates are disabled.')
      : value === 'generic' || value === 'github'
        ? t('council.customFeed', 'Custom update feed')
        : t('council.unknownFeed', 'Update feed unconfirmed')
  async function copyReport() {
    if (!councilId || busy) {
      return
    }
    setBusy(true)
    try {
      const report = await councilClient.getDiagnostics(councilId)
      setSource(report.updateSource)
      const version =
        /^\d{1,8}\.\d{1,8}\.\d{1,10}(?:-(?:dev|rc|hourly|adhoc|beta)(?:\.\d{1,14})?)?$/.test(
          report.appVersion
        )
          ? report.appVersion
          : '—'
      const platform = ['win32', 'darwin', 'linux', 'freebsd', 'openbsd'].includes(report.platform)
        ? report.platform
        : '—'
      const errors = report.recentErrors
        .slice(0, 12)
        .map(({ stage, code }) =>
          [
            ['drafting', 'discussing', 'reviewing', 'synthesizing'].includes(stage ?? '')
              ? stage
              : null,
            /^council_(?:stage_failed|invalid_review|workspace_unavailable|create_unsupported|interrupted(?:_unproven)?|remote_timeout|peer_changed|peer_unsupported|unpaired|turn_unproven|send_timed_out|invalid_output|turn_blocked|context_replaced|message_mismatch)$/.test(
              code
            )
              ? code
              : 'council_execution_failed'
          ]
            .filter(Boolean)
            .join(' · ')
        )
      await copy(
        [
          `Orca ${version} · ${platform}`,
          sourceLabel(report.updateSource),
          '',
          ...rows.map((row) => `${councilProviderName(row.agent)} · ${statuses[row.status]}`),
          '',
          t('council.recentErrors', 'Recent errors'),
          ...(errors.length ? errors : ['—'])
        ].join('\n')
      )
    } catch {
      toast.error(t('council.diagnosticError', 'Could not read diagnostics.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>
        {councilId
          ? sourceLabel(source)
          : t('council.saveForDiagnostics', 'Send the first message to view meeting diagnostics.')}
      </span>
      <Button
        size="xs"
        variant="ghost"
        disabled={busy || !councilId}
        onClick={() => void copyReport()}
      >
        <ClipboardCopy />
        {t('council.copyDiagnostics', 'Copy redacted diagnostics')}
      </Button>
    </div>
  )
}
