export const MAX_WRONG_PASSWORDS = 5;
export const LOCK_MINUTES = 15;

// Login failure codes shared by the login API route and the login form, so the
// same wording shows whether the form submitted via fetch or as a plain POST.
export const LOGIN_ERRORS = {
  missing_fields: "Enter your email and password.",
  // Also the answer for a locked account, so it doesn't reveal which accounts exist.
  invalid_credentials: `Incorrect email or password. After ${MAX_WRONG_PASSWORDS} wrong passwords an account is locked for ${LOCK_MINUTES} minutes.`,
  server_error: "We couldn't sign you in right now. Please try again in a moment.",
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERRORS;

export function loginErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return (LOGIN_ERRORS as Record<string, string>)[code] ?? LOGIN_ERRORS.server_error;
}
