import { AccountApiError } from '../../lib/account/account-api.ts';

/** The shortest password the server accepts (apps/sync, secrets.ts). */
export const PASSWORD_MIN_LENGTH = 12;

/** What to tell the person when an account request fails. */
export function accountErrorMessage(error: unknown): string {
  if (!(error instanceof AccountApiError)) return 'Something went wrong. Try again.';
  switch (error.code) {
    case 'invalid_credentials':
      return 'That email and password don’t match an account. If you’ve just signed up, confirm your email first.';
    case 'invalid_link':
      return 'This link has expired or has already been used.';
    case 'too_many_requests':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'network':
      return 'Can’t reach the sync server. Check your connection and try again.';
    case 'invalid_request':
      return 'Check the details and try again.';
    case 'workspace_taken':
      return 'Another account already uses this workspace’s id, so it can’t be published.';
    case 'email_mismatch':
      return 'That isn’t this account’s email address.';
    case 'signed_out':
      return 'You’re signed out. Sign in again to continue.';
    default:
      return 'Something went wrong. Try again.';
  }
}
