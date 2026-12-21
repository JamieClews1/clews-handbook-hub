/** Rules and wording for a signed-in customer changing their own portal password. */
export const MIN_PASSWORD_LENGTH = 8;

export type PasswordField = "current" | "next" | "confirm";
export type PasswordProblem = { field: PasswordField; message: string };

/** Checks the form before anything is sent. Returns the first problem, or null when it can be submitted. */
export function validatePasswordChange(current: string, next: string, confirmation: string): PasswordProblem | null {
  if (!current) return { field: "current", message: "Enter your current password." };
  if (next.length < MIN_PASSWORD_LENGTH) return { field: "next", message: `Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (next === current) return { field: "next", message: "Your new password must be different from your current one." };
  if (next !== confirmation) return { field: "confirm", message: "The two new passwords don't match." };
  return null;
}

type AuthLikeError = { code?: string; status?: number; message?: string } | null | undefined;

/** Turns a sign-in service failure into plain wording, pointing at the field the customer should fix. */
export function describePasswordError(error: AuthLikeError, step: "verify" | "update"): PasswordProblem {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  const lower = message.toLowerCase();
  if (error?.status === 429 || code.includes("rate_limit")) {
    return { field: "current", message: "Too many attempts. Please wait a minute and try again." };
  }
  if (lower.includes("timed out") || lower.includes("failed to fetch") || lower.includes("network")) {
    return step === "verify"
      ? { field: "current", message: "We couldn't reach the portal. Your password has not been changed — please check your connection and try again." }
      : { field: "next", message: "We couldn't confirm the change. Please try again; if it says your current password is wrong, your new password was saved." };
  }
  if (step === "verify") {
    if (code === "invalid_credentials" || lower.includes("invalid login")) return { field: "current", message: "That isn't your current password. Please check it and try again." };
    return { field: "current", message: "We couldn't check your current password. Please try again." };
  }
  if (code === "same_password" || lower.includes("different from the old")) return { field: "next", message: "Your new password must be different from your current one." };
  if (code === "weak_password" || lower.includes("weak") || lower.includes("pwned") || lower.includes("should contain") || lower.includes("at least")) {
    return { field: "next", message: lower.includes("pwned") || lower.includes("known to be weak")
      ? "That password has appeared in a known data leak, so it isn't safe to use. Please choose a different one."
      : `That password isn't strong enough. ${message || "Please choose a longer one."}` };
  }
  if (code === "current_password_mismatch" || lower.includes("current password")) return { field: "current", message: "That isn't your current password. Please check it and try again." };
  if (code === "session_not_found" || code === "session_expired" || error?.status === 401 || error?.status === 403) {
    return { field: "current", message: "Your sign-in has expired. Please sign out, sign in again and retry." };
  }
  return { field: "next", message: "We couldn't change your password. Please try again." };
}
