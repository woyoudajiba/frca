import { expect, it } from 'vitest'
import { councilSetupAction, councilSetupCommands, councilSetupStatus } from './council-setup'

it('distinguishes a missing program from login, uncertain probes and unsupported hosts', () => {
  const availability = { agent: 'codex', state: 'available', chatProgram: 'installable' } as const
  expect(councilSetupStatus({ availability })).toBe('not-installed')
  expect(councilSetupStatus({ availability, installed: true, supported: true })).toBe('installed')
  expect(
    councilSetupStatus({
      availability: { ...availability, chatProgram: 'available' },
      installed: false
    })
  ).toBe('not-installed')
  expect(councilSetupStatus({ installed: true, unavailable: { reason: 'cliMissing' } })).toBe(
    'not-installed'
  )
  expect(councilSetupStatus({ installed: true, unavailable: { reason: 'notSignedIn' } })).toBe(
    'needs-login'
  )
  expect(
    councilSetupStatus({
      installed: true,
      availability: { agent: 'codex', state: 'refused', reason: 'too-old' }
    })
  ).toBe('unknown')
  expect(
    councilSetupStatus({ installed: true, unavailable: { reason: 'agentCommandNotRunnable' } })
  ).toBe('unknown')
  expect(councilSetupStatus({ checking: true })).toBe('checking')
  expect(councilSetupStatus({})).toBe('unknown')
  expect(councilSetupStatus({ installed: true })).toBe('installed')
})

it('uses the destination shell and keeps interactive login instructions out of the startup line', () => {
  const windows = { platform: 'win32', shell: 'powershell', remote: false } as const
  const linux = { platform: 'linux', remote: true } as const
  expect(councilSetupCommands('codebuddy', windows)).toEqual({
    requiresNode: true,
    installCommand: 'npm.cmd install -g @tencent-ai/codebuddy-code',
    loginCommand: 'codebuddy.cmd',
    slashCommand: '/login'
  })
  expect(councilSetupCommands('codex', windows).installCommand).toMatch(
    /^powershell\.exe .*https:\/\/chatgpt\.com\/codex\/install\.ps1 /
  )
  expect(councilSetupCommands('codex', linux).loginCommand).toBe('codex login --device-auth')
  expect(councilSetupCommands('codebuddy', linux).installCommand).toBe(
    'npm install -g @tencent-ai/codebuddy-code'
  )
  expect(
    councilSetupCommands('antigravity', { ...linux, account: 'managed' }).loginCommand
  ).toBeNull()
  expect(councilSetupCommands('antigravity', { ...linux, account: 'system' }).loginCommand).toBe(
    'agy'
  )
})

it('uses Windows npm shims and preserves the DeepSeek registry and Gemini sign-in steps', () => {
  const windows = { platform: 'win32', shell: 'powershell', remote: false } as const
  const linux = { platform: 'linux', remote: true } as const
  expect(councilSetupCommands('gemini', windows)).toEqual({
    requiresNode: true,
    installCommand: 'npm.cmd install -g @google/gemini-cli',
    loginCommand: 'gemini.cmd',
    slashCommand: '/auth'
  })
  expect(councilSetupCommands('gemini', linux)).toEqual({
    requiresNode: true,
    installCommand: 'npm install -g @google/gemini-cli',
    loginCommand: 'gemini',
    slashCommand: '/auth'
  })
  expect(councilSetupCommands('dsh', windows)).toMatchObject({
    requiresNode: true,
    installCommand:
      'npm.cmd install -g @deepseek-ai/dsh@next --registry=https://registry.npmjs.org/',
    loginCommand: 'dsh.cmd web'
  })
  expect(councilSetupCommands('dsh', linux)).toMatchObject({
    requiresNode: true,
    installCommand: 'npm install -g @deepseek-ai/dsh@next --registry=https://registry.npmjs.org/',
    loginCommand: 'dsh web'
  })
})

it('keeps sign-in reachable when a model listing cannot confirm the account', () => {
  const installed = councilSetupStatus({ installed: true, supported: true })
  expect(councilSetupAction(installed, true)).toBe('login')
  expect(councilSetupAction('unknown', true)).toBe('login')
  expect(councilSetupAction('checking', false)).toBeNull()
  expect(councilSetupAction('unknown', false)).toBeNull()
  expect(councilSetupAction('needs-login', false)).toBe('login')
  expect(councilSetupAction('not-installed', true)).toBe('install')
})
