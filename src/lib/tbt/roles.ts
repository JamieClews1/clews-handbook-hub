/** Toolbox Talks permissions. These mirror the database rules (tbt_can_author, tbt_can_approve,
 *  tbt_can_deliver, tbt_is_admin), which stay the authority; the screens use them only to show or hide controls. */
export type TbtRole = "tbt_admin" | "tbt_author" | "tbt_approver" | "tbt_translation_reviewer" | "tbt_deliverer";

export type TbtAction =
  | "view_module"
  | "write_talks"
  | "approve"
  | "retire"
  | "manage_standard"
  | "manage_law_watch"
  | "manage_settings"
  | "run_sessions"
  | "review_translations";

const ALLOWED: Record<TbtAction, TbtRole[] | "any"> = {
  view_module: "any",
  write_talks: ["tbt_admin", "tbt_author", "tbt_approver"],
  approve: ["tbt_admin", "tbt_approver"],
  retire: ["tbt_admin"],
  manage_standard: ["tbt_admin"],
  manage_law_watch: ["tbt_admin"],
  manage_settings: ["tbt_admin"],
  run_sessions: ["tbt_admin", "tbt_deliverer"],
  review_translations: ["tbt_admin", "tbt_translation_reviewer"],
};

export function tbtCan(roles: readonly TbtRole[], action: TbtAction): boolean {
  const allowed = ALLOWED[action];
  if (allowed === "any") return roles.length > 0;
  return roles.some(r => allowed.includes(r));
}
