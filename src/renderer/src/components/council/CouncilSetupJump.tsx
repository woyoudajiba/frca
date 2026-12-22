import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import { councilProviders } from './council-setup'
import { useMeetingSetup } from './use-council-setup'

export function CouncilSetupJump({
  participant,
  onOpen
}: {
  participant?: CouncilParticipant
  onOpen?: () => void
}) {
  const t = useTranslate()
  const { setDialog } = useMeetingSetup()
  const provider = councilProviders.find((agent) => agent === participant?.agent)
  return (
    <Button
      size="xs"
      variant="outline"
      onClick={() => {
        onOpen?.()
        setDialog(provider ?? 'all', participant)
      }}
    >
      <LogIn />
      {provider ? t('council.loginSetup', 'Sign in or set up') : t('council.setup', 'Model setup')}
    </Button>
  )
}
