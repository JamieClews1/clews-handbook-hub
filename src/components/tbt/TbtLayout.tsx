import { Link, Outlet } from "react-router-dom";
import { ToolboxHeader } from "@/components/tbt/ToolboxHeader";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { TBT_LEGACY_PATH } from "@/lib/tbt/routes";

/** Shell for the rebuilt Toolbox Talks module: header, tabs and the page below them.
 *  Only people holding a Toolbox Talks permission get in; everyone else is pointed at today's pages. */
export function TbtLayout() {
  const { isMember, loading, error, refetch } = useTbtRoles();

  if (loading) {
    return <p className="p-6 text-[15px] text-tbt-mute" role="status">Loading Toolbox Talks…</p>;
  }
  if (error) {
    return (
      <TbtCard className="tbt-module mx-auto my-8 max-w-xl p-6">
        <TbtCardTitle>Toolbox Talks could not be loaded</TbtCardTitle>
        <p className="mt-2 text-[15px] text-tbt-mute">Your permissions could not be checked. Please try again.</p>
        <TbtButton className="mt-4" onClick={() => refetch()}>Try again</TbtButton>
      </TbtCard>
    );
  }
  if (!isMember) {
    return (
      <TbtCard className="tbt-module mx-auto my-8 max-w-xl p-6">
        <TbtCardTitle>This area is not open to you yet</TbtCardTitle>
        <p className="mt-2 text-[15px] text-tbt-mute">
          The new Toolbox Talks area is still being built. Your talks to read and sign are on the Toolbox Talks page.
        </p>
        <TbtButton asChild className="mt-4">
          <Link to={TBT_LEGACY_PATH}>Go to Toolbox Talks</Link>
        </TbtButton>
      </TbtCard>
    );
  }
  return (
    <div className="tbt-module min-h-full bg-tbt-canvas text-tbt-ink">
      <ToolboxHeader />
      <div className="mx-auto w-full max-w-screen-2xl p-4 sm:p-8">
        <Outlet />
      </div>
    </div>
  );
}
