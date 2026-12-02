import { Link, useParams } from "react-router-dom";
import { TbtButton } from "@/components/tbt/TbtButton";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { TBT_LEGACY_PATH } from "@/lib/tbt/routes";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Full-screen "Run a talk" page (no sidebar). The session steps arrive with the sessions phase. */
const TbtRunSessionPage = () => {
  const { sessionId } = useParams();
  const { can, loading } = useTbtRoles();
  const valid = !!sessionId && UUID.test(sessionId);

  return (
    <div className="tbt-module flex min-h-screen flex-col bg-tbt-canvas text-tbt-ink">
      <div className="flex min-h-14 items-center justify-between gap-4 bg-tbt-ink px-5 text-white">
        <p className="font-tbt-heading text-[22px] font-bold uppercase tracking-wide">Run a talk</p>
        <TbtButton asChild variant="hivis">
          <Link to={can("view_module") ? "/toolbox-talks/sessions" : TBT_LEGACY_PATH}>Leave</Link>
        </TbtButton>
      </div>
      <div className="tbt-stripes h-3" aria-hidden />
      <main className="flex flex-1 items-center justify-center p-6">
        <p className="max-w-xl text-center text-xl" role="status">
          {loading
            ? "Loading…"
            : !can("run_sessions")
              ? "Only people who deliver Toolbox Talks can run a session."
              : valid
                ? "Running a talk on this screen is being built."
                : "This session could not be found."}
        </p>
      </main>
    </div>
  );
};

export default TbtRunSessionPage;
