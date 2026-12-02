import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtComponentSamples } from "@/components/tbt/TbtComponentSamples";

interface TbtPlaceholderPageProps {
  title: string;
  note: string;
  showSamples?: boolean;
}

/** Empty body for a Toolbox Talks page whose phase has not been built yet. */
const TbtPlaceholderPage = ({ title, note, showSamples }: TbtPlaceholderPageProps) => (
  <div className="space-y-6">
    <TbtCard className="p-5 sm:p-6">
      <TbtCardTitle className="text-[30px] leading-9">{title}</TbtCardTitle>
      <p className="mt-2 text-[15px] text-tbt-mute">{note}</p>
    </TbtCard>
    {showSamples && <TbtComponentSamples />}
  </div>
);

export default TbtPlaceholderPage;
