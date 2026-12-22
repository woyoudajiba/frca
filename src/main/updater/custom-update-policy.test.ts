import { expect, it } from 'vitest'
import {
  allowedUpdateRequest,
  customUpdatePublish,
  resolveCustomUpdatePolicy
} from './custom-update-policy'

it('fails closed on empty, partial, insecure or upstream update sources, including redirected assets', () => {
  expect(customUpdatePublish({})).toBeNull()
  expect(customUpdatePublish({ ORCA_CUSTOM_GITHUB_OWNER: 'team' })).toBeNull()
  expect(
    customUpdatePublish({ ORCA_CUSTOM_GITHUB_OWNER: ' StablyAI ', ORCA_CUSTOM_GITHUB_REPO: 'Orca' })
  ).toBeNull()
  for (const url of [
    'http://updates.example.org/app',
    'https://user:pass@updates.example.org/',
    'https://github.com/stablyai/orca/releases/latest/download',
    'https://api.github.com/repos/STABLYAI/%6frca/releases',
    'https://github.com/stablyai%2Forca.git',
    'stablyai/orca'
  ]) {
    expect(resolveCustomUpdatePolicy({ provider: 'generic', url })).toBeNull()
    expect(allowedUpdateRequest(url)).toBe(false)
  }
})

it('keeps only trusted publishing fields and prefers the HTTPS feed', () => {
  const github = { ORCA_CUSTOM_GITHUB_OWNER: ' example ', ORCA_CUSTOM_GITHUB_REPO: 'fork' }
  expect(customUpdatePublish(github)).toEqual({
    provider: 'github',
    owner: 'example',
    repo: 'fork',
    releaseType: 'release'
  })
  expect(
    customUpdatePublish({
      ...github,
      ORCA_CUSTOM_UPDATE_URL: ' https://updates.example.org/desktop/ '
    })
  ).toEqual({ provider: 'generic', url: 'https://updates.example.org/desktop/' })
  expect(
    customUpdatePublish({ ...github, ORCA_CUSTOM_UPDATE_URL: 'https://github.com/stablyai/orca' })
  ).toBeNull()
})
