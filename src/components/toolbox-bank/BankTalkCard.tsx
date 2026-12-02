import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Archive, ArchiveRestore, Clock, Eye, MoreHorizontal, Pencil, Snowflake } from "lucide-react";
import { usageLabel, usesOf, type BankTalk, type BankUse } from "@/lib/toolbox-talk-bank";
import { AudienceChips } from "./bank-ui";

interface Props {
  talk: BankTalk;
  uses: BankUse[];
  onPreview: () => void;
  onUse: () => void;
  onEdit: () => void;
  onArchive: (archived: boolean) => void;
}

export const BankTalkCard = ({ talk, uses, onPreview, onUse, onEdit, onArchive }: Props) => {
  const live = usesOf(talk.id, uses).slice(0, 3);
  const archived = talk.status === "archived";
  return (
    <Card className={`flex h-full flex-col p-4 ${archived ? "opacity-70" : ""}`} data-testid="bank-card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{talk.category}</Badge>
        {talk.default_mandatory && <Badge variant="destructive">Mandatory by default</Badge>}
        {talk.status === "draft" && <Badge variant="outline">Draft</Badge>}
        {archived && <Badge variant="outline">Archived</Badge>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label={`More actions for ${talk.title}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}><Pencil className="mr-2 h-4 w-4" />Edit</DropdownMenuItem>
            {archived
              ? <DropdownMenuItem onClick={() => onArchive(false)}><ArchiveRestore className="mr-2 h-4 w-4" />Restore</DropdownMenuItem>
              : <DropdownMenuItem onClick={() => onArchive(true)}><Archive className="mr-2 h-4 w-4" />Archive</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <h3 className="text-lg font-semibold leading-snug">{talk.title}</h3>
      {talk.summary && <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{talk.summary}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {talk.duration_minutes != null && (
          <span className="inline-flex items-center gap-1 tabular-nums"><Clock className="h-4 w-4" />{talk.duration_minutes} min</span>
        )}
        <span className="inline-flex items-center gap-1"><Snowflake className="h-4 w-4" />{talk.season}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1"><AudienceChips types={talk.suggested_audience} /></div>
      <p className="mt-3 text-sm text-muted-foreground">
        {usageLabel(talk)}
        {live.map((u) => (
          <Link key={u.id} to={`/toolbox-talks/${u.id}`} className="ml-2 font-medium text-primary underline-offset-2 hover:underline">
            {u.reference_code}
          </Link>
        ))}
      </p>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Button variant="outline" size="sm" className="flex-1 whitespace-nowrap" onClick={onPreview}><Eye className="mr-1 h-4 w-4" />Preview</Button>
        <Button
          size="sm" className="flex-1 whitespace-nowrap" onClick={onUse} disabled={talk.status !== "ready"}
          title={talk.status === "draft" ? "Mark this talk as Ready (Edit) before using it" : archived ? "Restore this talk before using it" : undefined}
        >
          Use this talk
        </Button>
      </div>
    </Card>
  );
};
