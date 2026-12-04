import { Link, NavLink, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { TbtButton } from "@/components/tbt/TbtButton";
import { cn } from "@/lib/utils";
import { TBT_DASHBOARD_PATH, TBT_TABS } from "@/lib/tbt/routes";

/** Hi-vis header strip and tab row shared by every Toolbox Talks page. */
export function ToolboxHeader() {
  const { pathname } = useLocation();
  return (
    <header className="bg-tbt-surface">
      <div className="tbt-stripes px-4 py-5 sm:px-8 sm:py-6">
        {pathname !== TBT_DASHBOARD_PATH && !pathname.startsWith("/toolbox-talks/studio/") && (
          <TbtButton asChild variant="ghost" className="mb-2">
            <Link to={TBT_DASHBOARD_PATH}><ArrowLeft className="size-4" />Back to Toolbox Talk Dashboard</Link>
          </TbtButton>
        )}
        <h1 className="font-tbt-heading text-[40px] font-bold leading-[44px] text-tbt-ink">Toolbox Talks</h1>
        <p className="mt-1 font-tbt-sub text-base font-medium text-tbt-ink">
          Clews Recycling · Drivers and yard · Responsible person: Jamie Clews
        </p>
      </div>
      <nav aria-label="Toolbox Talks sections" className="overflow-x-auto border-b-2 border-tbt-ink">
        <ul className="flex min-w-max px-1 sm:px-4">
          {TBT_TABS.map(tab => (
            <li key={tab.path}>
              <NavLink
                to={tab.path}
                className={({ isActive }) =>
                  cn(
                    "flex min-h-11 items-center border-b-4 px-3 pt-1 font-tbt-heading text-[19px] font-semibold sm:px-4",
                    isActive ? "border-tbt-hivis text-tbt-ink" : "border-transparent text-tbt-mute hover:text-tbt-ink",
                  )
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
