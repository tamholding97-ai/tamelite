/**
 * An expected API error. Per docs/api-standard.md:
 *   400 -> every normal application error (validation, not found, conflicts, permissions…)
 *   401 -> authentication / access-token problems only
 * Clients branch on `code`, never on `message`.
 */
export class AppError extends Error {
  readonly code: string;
  readonly status: 400 | 401;

  constructor(code: string, message: string, status: 400 | 401 = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export const Errors = {
  validation: (message = "Invalid input") => new AppError("VALIDATION_ERROR", message),
  invalidRequest: (message = "Invalid request") => new AppError("INVALID_REQUEST", message),
  permissionDenied: () => new AppError("PERMISSION_DENIED", "You don't have permission to do this"),
  notAllowed: (message: string) => new AppError("ACTION_NOT_ALLOWED", message),
  authRequired: () => new AppError("AUTH_REQUIRED", "Authentication required", 401),
  tokenInvalid: () => new AppError("TOKEN_INVALID", "Access token invalid", 401),
  tokenExpired: () => new AppError("TOKEN_EXPIRED", "Access token expired", 401),
};
