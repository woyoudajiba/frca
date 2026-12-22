import { useSyncExternalStore } from 'react'
import { Layers, LayoutGrid, MessagesSquare, PanelLeft, Settings } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { activateRailDestination } from '@/components/app-rail/app-rail-destinations'
import { activateListRailItem, navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const key = 'orca:simple-mode'
let temporary: boolean | undefined

function readMode() {
  if (isWebClientLocation()) {
    return false
  }
  try {
    return temporary ?? localStorage.getItem(key) !== 'false'
  } catch {
    return temporary ?? true
  }
}

function subscribe(notify: () => void) {
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key === key) {
      temporary = undefined
      notify()
    }
  }
  window.addEventListener(key, notify)
  window.addEventListener('storage', changed)
  return () => {
    window.removeEventListener(key, notify)
    window.removeEventListener('storage', changed)
  }
}

export function useSimpleMode() {
  return useSyncExternalStore(subscribe, readMode, () => false)
}

function toggleMode() {
  const next = !readMode()
  try {
    localStorage.setItem(key, String(next))
    temporary = undefined
  } catch {
    temporary = next
  }
  window.dispatchEvent(new Event(key))
}

function NavButton({
  rail,
  label,
  icon: Icon,
  onClick,
  active,
  caption
}: {
  rail: boolean
  label: string
  icon: typeof Layers
  onClick: () => void
  active?: boolean
  caption?: string
}) {
  const button = (
    <Button
      size={rail ? (caption ? 'icon-lg' : 'icon-toolbar') : 'sm'}
      variant={active ? 'secondary' : 'ghost'}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={rail ? undefined : 'w-full justify-start'}
      onClick={onClick}
    >
      {rail && caption ? (
        <span className="flex flex-col items-center gap-0.5">
          <Icon />
          <span className="text-2xs">{caption}</span>
        </span>
      ) : (
        <>
          <Icon />
          {!rail && <span className="truncate">{label}</span>}
        </>
      )}
    </Button>
  )
  return rail ? (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  ) : (
    button
  )
}

export function ModeSwitch({ rail = false }: { rail?: boolean }) {
  const t = useTranslate()
  const simple = useSimpleMode()
  if (isWebClientLocation()) {
    return null
  }
  return (
    <div className={rail ? 'flex justify-center pb-1' : undefined}>
      <NavButton
        rail={rail}
        label={simple ? t('council.fullMode', 'Full mode') : t('council.simpleMode', 'Simple mode')}
        icon={simple ? LayoutGrid : PanelLeft}
        onClick={toggleMode}
      />
    </div>
  )
}

export function SimpleNavigation({ rail = false }: { rail?: boolean }) {
  const t = useTranslate()
  const view = useAppStoreKey('activeView')
  return (
    <div
      className={
        rail
          ? 'flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto pt-2 pb-1'
          : 'flex flex-col gap-1 px-2 pt-2 pb-1'
      }
      data-contextual-tour-target="sidebar-navigation"
    >
      <NavButton
        rail={rail}
        label={t('council.name', 'Multi-Model Council')}
        caption={t('council.shortName', 'Meet')}
        icon={MessagesSquare}
        active={view === 'council'}
        onClick={() => activateRailDestination('council')}
      />
      <NavButton
        rail={rail}
        label={t('council.projects', 'Workspaces')}
        icon={Layers}
        active={view === 'terminal'}
        onClick={() => {
          if (!rail && view === 'terminal') {
            appStoreActions.openModal('worktree-palette')
          } else {
            navigateFromRail(() =>
              activateListRailItem(
                { getState: useAppStore.getState, setState: useAppStore.setState },
                'workspaces'
              )
            )
          }
        }}
      />
      {rail && <div className="mt-auto" />}
      <NavButton
        rail={rail}
        label={t('council.appSettings', 'Settings')}
        icon={Settings}
        active={view === 'settings'}
        onClick={() => appStoreActions.openSettingsPage()}
      />
      <ModeSwitch rail={rail} />
    </div>
  )
}
