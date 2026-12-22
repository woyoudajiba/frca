import { useEffect, useState } from 'react'
import { Check, ChevronDown, Folder, FolderOpen, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandList,
  CommandItem,
  CommandInput,
  CommandEmpty
} from '@/components/ui/command'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useMeetingSetup } from './use-council-setup'
import { discoverLocalWorkspaces } from './council-local-workspaces'
import type { WorkspaceOption } from './council-workspace'

export function CouncilWorkspacePicker({ locked }: { locked: boolean }) {
  const t = useTranslate()
  const { defaultWorkspace, mixedWorkspaces, pickWorkspace, switchingWorkspace } = useMeetingSetup()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<WorkspaceOption[] | null>()
  useEffect(() => {
    if (!open || locked) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void discoverLocalWorkspaces(signal)
      .catch(() => null)
      .then((rows) => {
        if (!signal.aborted) {
          setList(rows)
        }
      })
    return () => controller.abort()
  }, [open, locked])
  const title = t('council.workspaceFolder', 'Workspace folder')
  const label = mixedWorkspaces
    ? t('council.multipleFolders', 'Multiple folders')
    : defaultWorkspace?.label || t('council.chooseFolder', 'Choose folder')
  const disabledLabel = switchingWorkspace
    ? t('council.switchingFolder', 'Switching folders…')
    : t(
        'council.folderLocked',
        'Wait for the meeting to finish its current work before switching folders.'
      )
  const button = (
    <Button
      size="sm"
      variant="outline"
      disabled={locked}
      className="w-full min-w-0"
      aria-label={`${title} · ${label}`}
      title={locked ? disabledLabel : label}
    >
      {switchingWorkspace ? <LoadingSpinner className="size-4" /> : <FolderOpen />}
      <span className="truncate">{label}</span>
      <ChevronDown />
    </Button>
  )
  function choose(workspace?: WorkspaceOption) {
    if (locked) {
      return
    }
    setOpen(false)
    if (!workspace || workspace.id !== defaultWorkspace?.id) {
      void pickWorkspace(workspace)
    }
  }
  return (
    <div className="order-last w-full min-w-0 @3xl:order-none @3xl:w-auto @3xl:max-w-48">
      {locked ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block" tabIndex={0} aria-label={disabledLabel}>
              {button}
            </span>
          </TooltipTrigger>
          <TooltipContent>{disabledLabel}</TooltipContent>
        </Tooltip>
      ) : (
        <Popover
          open={open}
          onOpenChange={(value) => {
            setOpen(value)
            setList(undefined)
          }}
        >
          <PopoverTrigger asChild>{button}</PopoverTrigger>
          <PopoverContent
            tone="panel"
            align="start"
            className="w-96 max-w-[calc(100vw-2rem)]"
            aria-label={title}
          >
            <div className="border-b px-3 py-2.5">
              <h2 className="text-sm font-semibold">{title}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {t(
                  'council.folderScope',
                  'All local models will use this folder. Remote models keep their own workspaces.'
                )}
              </p>
            </div>
            <Command>
              <CommandInput placeholder={t('council.searchFolders', 'Search folders')} />
              <CommandList>
                {list === undefined ? (
                  <div role="status" className="flex justify-center p-3">
                    <LoadingSpinner className="size-4" />
                  </div>
                ) : list === null ? (
                  <p role="alert" className="p-3 text-sm text-destructive">
                    {t(
                      'council.folderLoadError',
                      'Could not load local folders. Reopen the picker to retry.'
                    )}
                  </p>
                ) : (
                  <CommandEmpty>{t('council.noFolders', 'No matching folders')}</CommandEmpty>
                )}
                {list?.map((workspace) => (
                  <CommandItem
                    key={workspace.id}
                    value={workspace.id}
                    keywords={[workspace.label, workspace.path ?? '']}
                    onSelect={() => choose(workspace)}
                  >
                    <Folder />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{workspace.label}</span>
                      <span
                        className="block truncate text-xs text-muted-foreground"
                        title={workspace.path}
                      >
                        {workspace.path || workspace.id}
                      </span>
                    </span>
                    {workspace.id === defaultWorkspace?.id && <Check />}
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
            <div className="border-t p-1.5">
              <Button
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => choose()}
              >
                <Plus />
                {t('council.openLocalFolder', 'Open local folder…')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
