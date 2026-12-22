import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  getDisplayedUsagePercentage,
  normalizeUsagePercentageDisplay
} from '../../shared/agent-usage/display/usage-percentage-display'
import { closeTestStores, createStore, testState } from './persistence-test-harness'

it('shows remaining quota by default and restores both explicit choices after restart', async () => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-usage-display-'))
  try {
    const display = (value: unknown) =>
      getDisplayedUsagePercentage(25, normalizeUsagePercentageDisplay(value))
    const fresh = createStore()
    expect(display(undefined)).toBe(75)
    expect(display(fresh.getUI().usagePercentageDisplay)).toBe(75)
    fresh.updateUI({ usagePercentageDisplay: 'used' })
    await fresh.flushAsync()
    await closeTestStores()

    const reopened = createStore()
    expect(display(reopened.getUI().usagePercentageDisplay)).toBe(25)
    reopened.updateUI({ usagePercentageDisplay: 'remaining' })
    await reopened.flushAsync()
    await closeTestStores()
    expect(createStore().getUI().usagePercentageDisplay).toBe('remaining')
  } finally {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  }
})
