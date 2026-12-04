/** Routes of the rebuilt Toolbox Talks module. The dashboard sits at /toolbox-talks/dashboard
 *  until the switch-over, because /toolbox-talks is still today's Toolbox Talks page. */
export const TBT_DASHBOARD_PATH = "/toolbox-talks/dashboard";
export const TBT_LEGACY_PATH = "/toolbox-talks";

/** Shared sign-off also serves RAMS and inductions; only Toolbox Talks return here. */
export function massSignOffBackPath(documentType: string) {
  return documentType === "toolbox" ? TBT_DASHBOARD_PATH : "/portal";
}

export const TBT_TABS = [
  { label: "Dashboard", path: TBT_DASHBOARD_PATH },
  { label: "Talk creator", path: "/toolbox-talks/studio" },
  { label: "Talk bank", path: "/toolbox-talks/bank" },
  { label: "Ideas & plan", path: "/toolbox-talks/ideas" },
  { label: "Sessions", path: "/toolbox-talks/sessions" },
  { label: "Law watch", path: "/toolbox-talks/law" },
  { label: "Writing standard", path: "/toolbox-talks/standard" },
] as const;
