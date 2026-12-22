import { councilClient } from '@/runtime/council/council-client'
import { appStoreActions } from '@/store/actions'
import type { CouncilTurn } from '../../../../shared/council/council-types'
import { useEffect, useEffectEvent } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export function useCouncilShortcuts(create: () => void, search: () => void, cancel?: () => void) {
  const active = useAppStoreKey('activeView') === 'council'
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.shiftKey ||
      document.querySelector(
        '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-slot="popover-content"],[data-radix-popper-content-wrapper]'
      )
    ) {
      return
    }
    const mod = navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    let action
    if (mod && event.ctrlKey !== event.metaKey) {
      action = key === 'n' ? create : key === 'k' ? search : undefined
    } else if (
      key === 'escape' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !(
        event.target instanceof HTMLInputElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
    ) {
      action = cancel
    }
    if (action) {
      event.preventDefault()
      event.stopPropagation()
      action()
    }
  })
  useEffect(() => {
    if (!active) {
      return
    }
    const listener = (event: KeyboardEvent) => handle(event)
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [active])
}

export function cancelCouncilActivity(turn: CouncilTurn) {
  const output = !turn.currentStage && turn.outputs.find((o) => o.status === 'running')
  return output
    ? appStoreActions.controlCouncilParticipant(turn, output, 'cancel')
    : councilClient.cancel(turn.councilId, turn.id)
}
