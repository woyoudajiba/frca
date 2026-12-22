import type { Translate } from '@/i18n/use-translate'

// A provider may return a full command or stack trace. Only recognized codes select copy.
export function councilErrorCopy(code?: string | null) {
  switch (code) {
    case 'council_send_refused':
    case 'council_create_refused':
    case 'council_send_exit_41':
    case 'council_exit_41':
    case 'exit 41':
      return { key: 'council.sendRefused', suggestSetup: true } as const
    case 'council_auth_required':
    case 'council_auth_failed':
    case 'council_auth_error':
    case 'council_authentication_failed':
    case 'council_create_not_signed_in':
    case 'council_send_auth_failed':
    case 'council_auth_expired':
    case 'council_unauthorized':
    case 'council_not_signed_in':
    case 'council_login_required':
    case 'council_send_not_signed_in':
    case 'council_send_unauthorized':
    case 'council_send_auth_required':
    case 'notSignedIn':
      return { key: 'council.loginNeeded', suggestSetup: true } as const
    case 'cliMissing':
    case 'agentCommandNotRunnable':
    case 'council_cli_missing':
    case 'council_cli_not_found':
    case 'council_not_installed':
    case 'council_missing_cli':
    case 'council_command_not_found':
    case 'council_send_cli_missing':
    case 'council_create_cli_missing':
      return { key: 'council.checkInstall', suggestSetup: true } as const
    case 'council_provider_unsupported':
    case 'council_create_unsupported':
    case 'council_send_structured_agent_session_unsupported':
    case 'council_create_structured_agent_session_unsupported':
      return { key: 'council.unsupportedProvider', suggestSetup: true } as const
    case 'council_workspace_mismatch':
    case 'council_workspace_unavailable':
      return { key: 'council.checkWorkspace', suggestSetup: false } as const
    case 'council_peer_unsupported':
    case 'council_peer_changed':
    case 'council_unpaired':
    case 'council_unverified_peer':
    case 'council_ssh_unsupported':
      return { key: 'council.checkConnection', suggestSetup: false } as const
    case 'council_timeout':
    case 'council_remote_timeout':
    case 'council_send_timeout':
    case 'council_send_timed_out':
      return { key: 'council.replyTimeout', suggestSetup: false } as const
    case 'council_cancelled':
    case 'council_send_cancelled':
    case 'council_send_cancellation':
      return { key: 'council.cancelled', suggestSetup: false } as const
    case 'council_operation_interrupted':
    case 'council_interrupted_unproven':
    case 'council_interrupted':
    case 'council_send_superseded':
    case 'council_context_replaced':
      return { key: 'council.interrupted', suggestSetup: false } as const
    case 'council_busy':
    case 'council_send_agent_session_conflict':
    case 'council_create_agent_session_conflict':
      return { key: 'council.modelBusy', suggestSetup: false } as const
    case 'council_send_shared':
    case 'council_send_unproven':
    case 'council_turn_unproven':
    case 'council_session_mismatch':
    case 'council_provider_mismatch':
    case 'council_message_mismatch':
      return { key: 'council.unverifiedReply', suggestSetup: false } as const
    case 'council_turn_blocked':
    case 'council_send_blocked':
      return { key: 'council.inputNeeded', suggestSetup: true } as const
    case 'No Council participants selected':
    case 'council_missing_participant':
      return { key: 'council.enableOne', suggestSetup: false } as const
    case 'No valid Council drafts':
      return { key: 'council.noReplies', suggestSetup: false } as const
    case 'council_send_failure':
    case 'council_execution_failed':
    case 'council_invalid_output':
    case 'No valid synthesis':
      return { key: 'council.modelFailed', suggestSetup: true } as const
    default:
      return { key: 'council.unknownFailure', suggestSetup: false } as const
  }
}

export function councilErrorMessage(t: Translate, code?: string | null) {
  switch (councilErrorCopy(code).key) {
    case 'council.sendRefused':
      return t(
        'council.sendRefused',
        'The message could not be sent to this model. You may need to sign in or renew access.'
      )
    case 'council.loginNeeded':
      return t('council.loginNeeded', 'Sign in to this model, then try again.')
    case 'council.checkInstall':
      return t(
        'council.checkInstall',
        'Orca could not start this model. Check its installation on the selected computer.'
      )
    case 'council.unsupportedProvider':
      return t(
        'council.unsupportedProvider',
        'This computer does not support the selected model. Check setup or choose another model.'
      )
    case 'council.checkWorkspace':
      return t(
        'council.checkWorkspace',
        'The model could not open the selected workspace. Check the folder and its permissions.'
      )
    case 'council.checkConnection':
      return t(
        'council.checkConnection',
        'Check the remote connection and make sure both computers have compatible versions of Orca.'
      )
    case 'council.replyTimeout':
      return t('council.replyTimeout', 'The model took too long to respond. Try again later.')
    case 'council.cancelled':
      return t('council.cancelled', 'Cancelled')
    case 'council.interrupted':
      return t(
        'council.interrupted',
        'The request was interrupted. Check any files the model may have changed before retrying.'
      )
    case 'council.modelBusy':
      return t(
        'council.modelBusy',
        'The model is busy. Wait for the current request to finish and try again.'
      )
    case 'council.unverifiedReply':
      return t(
        'council.unverifiedReply',
        'Orca could not confirm which reply belongs to this message. Try again.'
      )
    case 'council.inputNeeded':
      return t(
        'council.inputNeeded',
        'The model needs input or approval. Check its settings before retrying.'
      )
    case 'council.enableOne':
      return t('council.enableOne', 'Include at least one participant.')
    case 'council.noReplies':
      return t(
        'council.noReplies',
        'No model returned an answer. Check the individual responses below.'
      )
    case 'council.modelFailed':
      return t(
        'council.modelFailed',
        'The model did not return a usable answer. Check its setup and try again.'
      )
    case 'council.unknownFailure':
      return t(
        'council.unknownFailure',
        'The request could not be completed. Try again or choose another model.'
      )
  }
}
