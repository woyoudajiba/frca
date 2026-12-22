import { expect, it } from 'vitest'
import { councilErrorCopy, councilErrorMessage } from './council-error-copy'

it('offers setup for possible authentication failures without treating every refusal as a confirmed sign-out', () => {
  expect(councilErrorCopy('council_send_refused')).toEqual({
    key: 'council.sendRefused',
    suggestSetup: true
  })
  expect(councilErrorCopy('notSignedIn')).toEqual({
    key: 'council.loginNeeded',
    suggestSetup: true
  })
  expect(councilErrorCopy('council_cli_missing').suggestSetup).toBe(true)
  expect(councilErrorCopy('council_workspace_mismatch').suggestSetup).toBe(false)
  expect(councilErrorCopy('council_send_timed_out').suggestSetup).toBe(false)
  expect(councilErrorCopy('council_operation_interrupted').suggestSetup).toBe(false)
  expect(councilErrorCopy('council_cancelled').suggestSetup).toBe(false)
})

it('never projects provider messages, secret-like suffixes or stack traces into display text', () => {
  for (const raw of [
    'council_send_refused\n    at provider(secret-path:10)',
    'Authorization: Bearer secret-token',
    'council_secret_private',
    '__proto__'
  ]) {
    expect(councilErrorCopy(raw)).toEqual({ key: 'council.unknownFailure', suggestSetup: false })
    expect(councilErrorMessage((_key, fallback) => fallback, raw)).not.toMatch(
      /secret|Bearer|provider|__proto__/
    )
  }
})
