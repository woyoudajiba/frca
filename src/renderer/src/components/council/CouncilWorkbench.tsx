import {
  createContext,
  useContext,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilTurn, CouncilParticipant } from '../../../../shared/council/council-types'
import { CouncilSessionSidebar } from './CouncilSessionSidebar'
import { CouncilHeader } from './CouncilHeader'
import { CouncilArtifactPane, CouncilPaneResize } from './CouncilArtifactPane'
import { collectTurnArtifacts, type CouncilArtifact } from './council-turn-artifacts'

function useColumnWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const measure = () => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

export type CouncilNavigation = {
  focusSearch: () => void
  showSessions: boolean
  toggleSessions: () => void
  onNew: () => void
}

export function CouncilSessionsFrame({
  onNew,
  children
}: {
  onNew: () => void
  children: (nav: CouncilNavigation) => ReactNode
}) {
  const t = useTranslate()
  const { ref, width } = useColumnWidth()
  const [collapsed, setCollapsed] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const compact = width < 760
  const create = () => {
    setOverlay(false)
    onNew()
  }
  const [searchRequest, requestSearch] = useState(0)
  const sidebar = (
    <CouncilSessionSidebar
      searchRequest={searchRequest}
      onSelect={() => setOverlay(false)}
      onNew={create}
    />
  )
  return (
    <div ref={ref} className="flex min-h-0 min-w-0 flex-1">
      {!compact && !collapsed && (
        <aside className="w-60 shrink-0 border-r border-border">{sidebar}</aside>
      )}
      {compact && overlay && (
        <Sheet open onOpenChange={setOverlay}>
          <SheetContent side="left" className="max-w-xs" aria-describedby={undefined}>
            <SheetTitle className="sr-only">{t('council.history', 'History')}</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
      )}
      {children({
        focusSearch: () => {
          if (compact) {
            setOverlay(true)
          } else {
            setCollapsed(false)
          }
          requestSearch((n) => n + 1)
        },
        showSessions: compact ? overlay : !collapsed,
        toggleSessions: () => (compact ? setOverlay(!overlay) : setCollapsed(!collapsed)),
        onNew: create
      })}
    </div>
  )
}

type Actions = {
  artifacts: CouncilArtifact[]
  showArtifact: (id: string, source?: boolean) => void
  insert: (value: string) => void
  participants: CouncilParticipant[]
  retry: (id: string) => void
  locked: boolean
}
const CouncilActions = createContext<Actions | null>(null)

export function useCouncilActions() {
  const actions = useContext(CouncilActions)
  if (!actions) {
    throw new Error('Missing Council workbench')
  }
  return actions
}

export function CouncilWorkbench({
  nav,
  turns,
  title,
  onManage,
  children,
  insert,
  participants,
  retry,
  locked
}: {
  nav: CouncilNavigation
  turns: CouncilTurn[]
  title?: string
  onManage: () => void
  children: ReactNode
} & Omit<Actions, 'artifacts' | 'showArtifact'>) {
  const t = useTranslate()
  const { ref, width } = useColumnWidth()
  const [paneWidth, setPaneWidth] = useState(420)
  const [selection, select] = useState<{ id: string; revision: number; source: boolean } | null>(
    null
  )
  const showArtifact = useCallback(
    (id: string, source = false) =>
      select((previous) => ({ id, source, revision: (previous?.revision ?? 0) + 1 })),
    []
  )
  // Live updates replace one turn. Keep older Markdown trees out of the streaming path.
  const [indexed] = useState(() => new WeakMap<CouncilTurn, CouncilArtifact[]>())
  const artifacts = useMemo(
    () =>
      turns.flatMap((turn) => {
        const cached = indexed.get(turn)
        if (cached) {
          return cached
        }
        const items = collectTurnArtifacts([turn])
        indexed.set(turn, items)
        return items
      }),
    [turns, indexed]
  )
  const actions = useMemo(
    () => ({ insert, participants, retry, locked, artifacts, showArtifact }),
    [insert, participants, retry, locked, artifacts, showArtifact]
  )
  const compact = width < 760
  const max = Math.floor(width / 2)
  const size = Math.min(max, paneWidth)
  const close = () => select(null)
  const open = selection !== null
  const pane = (
    <CouncilArtifactPane
      items={artifacts}
      selected={selection?.id}
      revision={selection?.revision}
      source={selection?.source}
      onSelect={showArtifact}
      onClose={close}
    />
  )
  return (
    <CouncilActions.Provider value={actions}>
      <div ref={ref} className="flex min-h-0 min-w-0 flex-1">
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          <CouncilHeader
            {...nav}
            title={title}
            turns={turns}
            locked={actions.locked}
            onManage={onManage}
            artifactCount={artifacts.length}
            showPane={open}
            togglePane={() => (open ? close() : showArtifact(artifacts.at(-1)?.id ?? ''))}
          />
          {children}
        </div>
        {open &&
          (compact ? (
            <Sheet
              open
              onOpenChange={(value) => {
                if (!value) {
                  close()
                }
              }}
            >
              <SheetContent
                className="w-full sm:max-w-xl"
                showCloseButton={false}
                aria-describedby={undefined}
              >
                <SheetTitle className="sr-only">
                  {t('council.artifacts', 'Deliverables')}
                </SheetTitle>
                {pane}
              </SheetContent>
            </Sheet>
          ) : (
            <aside
              className="relative min-h-0 shrink-0 border-l border-border"
              style={{ width: size }}
            >
              <CouncilPaneResize width={size} max={max} onResize={setPaneWidth} />
              {pane}
            </aside>
          ))}
      </div>
    </CouncilActions.Provider>
  )
}
