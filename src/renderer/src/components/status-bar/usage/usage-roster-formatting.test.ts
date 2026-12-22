import { expect, it } from 'vitest'
import { formatPlanLabel } from './usage-roster-formatting'

it('recognizes only the Codex Pro Lite aliases as Pro', () => {
  for (const plan of ['prolite', ' PRO_LITE ', 'Pro-Lite']) {
    expect(formatPlanLabel(plan, 'codex')).toBe('Pro')
  }
  expect(formatPlanLabel('pro_lite', 'claude')).toBe('Pro Lite')
  expect(formatPlanLabel('pro_lite_trial', 'codex')).toBe('Pro Lite Trial')
})
