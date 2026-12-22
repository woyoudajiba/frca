import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState
} from 'react'
import { useAgentMenuLaunchFacts } from '@/components/agent/launch-menu/agent-menu-launch-facts'
import { useHostStructuredAgentAvailability } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent-availability'
import { readModelMenuCatalog } from '@/runtime/native-chat/model-catalogs/model-menu-catalog-read'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getRuntimeTargetHostId,
  hostRouteForAuthority
} from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  AGENT_SESSION_MODEL_CATALOG_RELIST_RUNTIME_CAPABILITY,
  STRUCTURED_AGENT_SESSION_AVAILABILITY_RUNTIME_CAPABILITY
} from '../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import type { AgentSessionUnavailable } from '../../../../shared/agent-session/failures/agent-session-availability'
import type { CouncilParticipant } from '../../../../shared/council/council-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { readCouncilInventory, type CouncilInventory } from './council-quick-meeting'
import {
  councilProviders,
  councilSetupAction,
  councilSetupStatus,
  type CouncilProvider
} from './council-setup'
import { participantHost } from './CouncilSelect'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import type { CouncilWorkspace } from '@/runtime/council/council-host-discovery'
import { assignCouncilWorkspace, isLocalParticipant, localWorkspace } from './council-workspace'
import { openLocalCouncilFolder } from './council-local-workspaces'

type Probe = { unavailable?: AgentSessionUnavailable; failed?: boolean }
type Scan = {
  key: string
  inventory: CouncilInventory | null
  probes: Partial<Record<CouncilProvider, Probe>>
}

export function useCouncilSetup(
  participants: CouncilParticipant[] | undefined,
  onWorkspaceChange: (participants: CouncilParticipant[]) => Promise<unknown>
) {
  const t = useTranslate()
  const [preferred, setPreferred] = useState<CouncilWorkspace>()
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false)
  const choosing = useRef<AbortController | null>(null)
  useEffect(() => () => choosing.current?.abort(), [])
  const active = useAppStoreKey('activeWorktreeId')
  const activeHost = useAppStoreKey('activeWorkspaceExecutionHostId') ?? 'local'
  const [selected, select] = useState<string>()
  const [focus, setFocus] = useState<{
    provider: CouncilProvider | 'all'
    participant?: CouncilParticipant
  } | null>(null)
  function setDialog(provider: CouncilProvider | 'all' | null, participant?: CouncilParticipant) {
    setFocus(provider ? { provider, participant } : null)
  }
  const [revision, setRevision] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [scan, setScan] = useState<Scan>()
  const locations =
    participants?.filter(
      (p, index) =>
        participants.findIndex(
          (other) =>
            participantHost(p) === participantHost(other) && p.workspace.id === other.workspace.id
        ) === index
    ) ?? []
  const localLocations = locations.filter(isLocalParticipant)
  const mixedWorkspaces = localLocations.length > 1
  // A historical turn may belong to a different workspace than the current roster.
  const location =
    focus?.participant ??
    locations.find((p) => p.id === selected) ??
    (preferred
      ? localLocations[0]
      : (locations.find((p) => participantHost(p) === activeHost && p.workspace.id === active) ??
        locations[0]))
  const endpoint = location?.workspace.authority.endpoint
  const environmentId = endpoint?.kind === 'environment' ? endpoint.environmentId : null
  const target = useMemo<RuntimeClientTarget>(
    () => (environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }),
    [environmentId]
  )
  const host = getRuntimeTargetHostId(target)
  const facts = useAgentMenuLaunchFacts({
    kind: location?.workspaceKind ?? 'floating',
    executionHostId: host
  })
  const capabilities = facts.capabilities?.split(',')
  const health = useHostStructuredAgentAvailability(
    capabilities?.includes(STRUCTURED_AGENT_SESSION_AVAILABILITY_RUNTIME_CAPABILITY)
      ? { ...facts, hold: true }
      : null
  )
  const relist =
    revision > 0 && !!capabilities?.includes(AGENT_SESSION_MODEL_CATALOG_RELIST_RUNTIME_CAPABILITY)
  const local = !location || hostRouteForAuthority(location.workspace.authority).at === 'local'
  const isInitial = useEffectEvent(() => !location && !preferred)
  const workspaceId =
    location?.workspace.id ?? preferred?.id ?? (activeHost === 'local' ? active : null)
  const key = JSON.stringify([
    host,
    workspaceId,
    local,
    facts.runtimeId,
    facts.pairingRevision,
    facts.contact,
    revision
  ])
  const current = scan?.key === key ? scan : undefined
  const inventory = current?.inventory
  const workspace = inventory?.workspace
  const defaultWorkspace = mixedWorkspaces
    ? undefined
    : localLocations[0]
      ? localWorkspace(localLocations[0])
      : (preferred ?? (location ? undefined : workspace))

  async function pickWorkspace(next?: CouncilWorkspace) {
    if (choosing.current) {
      return
    }
    const controller = new AbortController()
    choosing.current = controller
    setSwitchingWorkspace(true)
    try {
      const selectedWorkspace = next ?? (await openLocalCouncilFolder(controller.signal))
      if (!selectedWorkspace || controller.signal.aborted) {
        return
      }
      if (!participants || localLocations.length) {
        await onWorkspaceChange(assignCouncilWorkspace(participants ?? [], selectedWorkspace))
      }
      if (!controller.signal.aborted) {
        select(undefined)
        setPreferred(selectedWorkspace)
      }
    } catch {
      if (!controller.signal.aborted) {
        toast.error(
          t(
            'council.folderChangeError',
            'Could not switch folders. Check the workspace and try again.'
          )
        )
      }
    } finally {
      choosing.current = null
      if (!controller.signal.aborted) {
        setSwitchingWorkspace(false)
      }
    }
  }

  useEffect(() => {
    if (!local || !facts.hostOnline) {
      setScan({ key, inventory: null, probes: {} })
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void readCouncilInventory(target, workspaceId, isInitial(), signal).then(
      (result) => {
        if (signal.aborted) {
          return
        }
        setScan({ key, inventory: result, probes: {} })
        for (const agent of councilProviders) {
          if (!result.usable.includes(agent)) {
            continue
          }
          const worktree = result.workspace ? `id:${result.workspace.id}` : undefined
          void readModelMenuCatalog({ target, agent, worktree, relist }, true, signal)
            .then(
              (report): Probe => ({
                unavailable: report?.unavailable,
                failed: !report || report.waitExpired
              }),
              (): Probe => ({ failed: true })
            )
            .then((probe) => {
              if (!signal.aborted) {
                setScan((prev) =>
                  prev?.key === key ? { ...prev, probes: { ...prev.probes, [agent]: probe } } : prev
                )
              }
            })
        }
      },
      () => {
        if (!signal.aborted) {
          setScan({ key, inventory: null, probes: {} })
        }
      }
    )
    return () => controller.abort()
  }, [target, key, workspaceId, facts.hostOnline, local, relist])

  async function refresh() {
    if (refreshing || !local) {
      return
    }
    setRefreshing(true)
    // Older hosts can still answer the normal inventory read after a refresh refusal.
    await callRuntimeRpc(
      target,
      'preflight.refreshAgents',
      {
        ...(workspace
          ? { worktreeId: workspace.id, worktreeHostId: 'local' }
          : { configuredWindowsRuntime: true }),
        userInitiated: true
      },
      { timeoutMs: 15000 }
    ).catch(() => undefined)
    setRefreshing(false)
    setRevision((value) => value + 1)
  }

  const rows = councilProviders.map((agent) => {
    const probe = current?.probes[agent]
    const availability = health?.state === 'received' ? health.byAgent.get(agent) : undefined
    const installed = inventory?.installed.includes(agent)
    const status: ReturnType<typeof councilSetupStatus> =
      !current || refreshing
        ? 'checking'
        : !inventory || !inventory.available.includes(agent)
          ? 'unknown'
          : councilSetupStatus({
              availability,
              installed,
              supported: !installed || (inventory.usable.includes(agent) && !probe?.failed),
              checking: inventory.usable.includes(agent) && !probe,
              unavailable: probe?.unavailable
            })
    return {
      agent,
      status,
      action: councilSetupAction(status, !!installed && !!inventory?.available.includes(agent)),
      account: probe?.unavailable?.reason === 'notSignedIn' ? probe.unavailable.account : undefined
    }
  })
  const needsSetup = rows.filter(
    (row) => row.status === 'not-installed' || row.status === 'needs-login'
  )
  return {
    target,
    host,
    platform: facts.hostPlatform,
    workspace,
    defaultWorkspace,
    mixedWorkspaces,
    switchingWorkspace,
    pickWorkspace,
    locations,
    location,
    select,
    inventory,
    rows,
    needsSetup,
    dialog: focus?.provider ?? null,
    pinnedLocation: !!focus?.participant,
    setDialog,
    refresh
  }
}

export type CouncilSetup = ReturnType<typeof useCouncilSetup>
export const CouncilSetupContext = createContext<CouncilSetup | null>(null)
export function useMeetingSetup() {
  const setup = useContext(CouncilSetupContext)
  if (!setup) {
    throw new Error('Missing Council setup context')
  }
  return setup
}
