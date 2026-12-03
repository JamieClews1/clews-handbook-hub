import { useState } from "react";
import { Languages } from "lucide-react";
import { toast } from "sonner";
import { TbtButton, type TbtButtonProps } from "./TbtButton";
import { tbtClaude } from "@/lib/tbt/claude";

interface Props {
  versionId: string | null;
  /** Drafts save first; approved live versions omit this so their wording is never saved again. */
  beforeTranslate?: () => Promise<string | null>;
  disabled?: boolean;
  variant?: TbtButtonProps["variant"];
  className?: string;
  onTranslated: (saved: string[]) => void;
}

/** Translate the saved version with DeepL without changing its English wording or approval. */
export function DeepLTranslateButton({ versionId, beforeTranslate, disabled, variant = "secondary", className, onTranslated }: Props) {
  const [busy, setBusy] = useState(false);

  const translate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const id = beforeTranslate ? await beforeTranslate() : versionId;
      if (!id) throw new Error("Save the talk first, then try again.");
      const result = await tbtClaude<{ saved: string[] }>("translate", {
        version_id: id,
        languages: ["pl", "uk", "ro"],
      });
      const saved = result.saved ?? [];
      onTranslated(saved);
      toast.success(`DeepL saved ${saved.length} translations. The approved English version is unchanged.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "DeepL could not translate this version. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <TbtButton
      variant={variant}
      className={className}
      disabled={disabled || busy || (!versionId && !beforeTranslate)}
      onClick={() => void translate()}
    >
      <Languages />{busy ? "DeepL translating…" : "DeepL Translate"}
    </TbtButton>
  );
}
