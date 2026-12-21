import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { driverAction, fileToBase64 } from "@/lib/driver-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  AlertTriangle,
  Award,
  Boxes,
  Camera,
  Check,
  ChevronLeft,
  ClipboardList,
  Loader2,
  LogOut,
  Plus,
  Trophy,
  Truck,
  X,
} from "lucide-react";
import { cn, compareAssetNumbers } from "@/lib/utils";

const isRoroType = (n: string) => /ro\s*ro|roll\s*on/i.test(n);
const isSkipType = (n: string) => /skip|yard|yd/i.test(n);
const containerAssetType = (
  n: string,
  sizeTypes?: Record<string, string>,
) => {
  const configured = sizeTypes?.[n.trim().toUpperCase()];
  if (configured === "roro" || configured === "skip") return configured;
  return isRoroType(n) ? "roro" : "skip";
};

interface Reporter {
  id: string;
  name: string;
  /** "office" = portal staff using the Office App (signed in with their own account). */
  type: "driver" | "yard" | "office";
}

interface InventoryRow {
  id: string;
  asset_number: string;
  asset_type: string;
  size?: string | null;
  condition: string | null;
  repairs_required: boolean;
  last_location: string | null;
  last_cataloged_at: string | null;
  photos?: (string | { url: string; label?: string })[] | null;
  tags?: string[] | null;
}

/** A bin only needs more info when the office has tagged it (e.g. "More photos needed"). */
const needsMoreInfo = (i: InventoryRow) =>
  (i.tags || []).some((t) => t.toLowerCase().includes("photo"));

const missingBits = (i: InventoryRow) =>
  (i.tags || []).filter((t) => t.toLowerCase().includes("photo")).join(" · ");


const numericSort = (a: InventoryRow, b: InventoryRow) =>
  compareAssetNumbers(a.asset_number, b.asset_number);

interface MyReport {
  id: string;
  asset_number: string;
  asset_type: string;
  condition: string | null;
  photos: (string | { url: string; label?: string })[] | null;
  points_awarded: number | null;
  created_at: string;
}

interface PhotoItem {
  url: string;
  label?: string;
}

interface LeaderboardEntry {
  reporter_name: string;
  points: number;
  reports: number;
}

interface HubData {
  inventory: InventoryRow[];
  myReports: MyReport[];
  myPoints: number;
  leaderboard: LeaderboardEntry[];
  containerTypes: string[];
  sizeTypes?: Record<string, string>;
}

type Tab = "logged" | "reports" | "points";

const CONDITIONS = ["New", "Good", "Fair", "Poor"];
const SIX_MONTHS_MS = 1000 * 60 * 60 * 24 * 182;

/* ─── Catalogue flow ─── */
const SkipTrackerFlow = ({
  reporter,
  inventory,
  containerTypes,
  sizeTypes,
  onBack,
  onSubmitted,
  preset,
}: {
  reporter: Reporter;
  inventory: InventoryRow[];
  containerTypes: string[];
  sizeTypes?: Record<string, string>;
  onBack: () => void;
  onSubmitted: () => void;
  preset?: { number: string; type: string } | null;
}) => {
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [assetType, setAssetType] = useState<"skip" | "roro" | null>(
    preset?.type === "roro" ? "roro" : preset?.type === "skip" ? "skip" : null,
  );
  const [containerType, setContainerType] = useState<string>("");

  const [assetNumber, setAssetNumber] = useState(preset?.number ?? "");
  const [condition, setCondition] = useState<string>("Good");
  const [repairsRequired, setRepairsRequired] = useState(false);
  const [repairNotes, setRepairNotes] = useState("");
  const [location, setLocation] = useState("");
  const [ticket, setTicket] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [pendingPhotoLabel, setPendingPhotoLabel] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // The already-catalogued bin matching the number being entered (if any)
  const existingBin = useMemo(() => {
    const num = assetNumber.trim().toLowerCase();
    if (!num) return null;
    return (
      inventory.find((i) => i.asset_number.trim().toLowerCase() === num) ?? null
    );
  }, [assetNumber, inventory]);

  const existingPhotos = useMemo(
    () =>
      (existingBin?.photos || []).map((p) =>
        typeof p === "string" ? { url: p, label: undefined } : p,
      ),
    [existingBin],
  );

  // Prefill from the existing record so the driver can see / keep what's already known.
  const prefilledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!existingBin) {
      prefilledFor.current = null;
      return;
    }
    if (prefilledFor.current === existingBin.id) return;
    prefilledFor.current = existingBin.id;
    const sizeMatch =
      existingBin.size &&
      containerTypes.find((c) => c.toLowerCase() === existingBin.size!.toLowerCase());
    setContainerType(sizeMatch || "");
    setAssetType(sizeMatch ? containerAssetType(sizeMatch, sizeTypes) : existingBin.asset_type === "roro" ? "roro" : "skip");
    if (existingBin.condition && CONDITIONS.includes(existingBin.condition)) {
      setCondition(existingBin.condition);
    }
    setRepairsRequired(!!existingBin.repairs_required);
    setLocation(existingBin.last_location || "");
  }, [existingBin, containerTypes, sizeTypes]);




  const PHOTO_OPTIONS = ["Front", "Back", "Side 1", "Side 2"];

  // Any profile can be opened and edited. Points are only earned when the bin
  // is new or still missing info — a satisfactory (green) one earns nothing.
  const earnsPoints = useMemo(() => {
    if (!existingBin) return true;
    return needsMoreInfo(existingBin) || existingPhotos.length < 4;
  }, [existingBin, existingPhotos]);

  // The exact bin being topped up (already logged, still missing info)
  const topUpTarget = useMemo(
    () => (existingBin && needsMoreInfo(existingBin) ? existingBin : null),
    [existingBin],
  );


  // Bins of this type already catalogued, filtered as the driver types
  const matchingCatalogued = useMemo(() => {
    if (!assetType) return [];
    const num = assetNumber.trim().toLowerCase();
    return inventory
      .filter(
        (i) =>
          i.asset_type === assetType &&
          (!num || i.asset_number.toLowerCase().includes(num)),
      )
      .sort((a, b) => compareAssetNumbers(a.asset_number, b.asset_number))
      .slice(0, 120);
  }, [assetNumber, assetType, inventory]);

  // Sizes available for the chosen asset type
  const sizeOptions = useMemo(
    () =>
      assetType
        ? containerTypes.filter((t) => containerAssetType(t, sizeTypes) === assetType)
        : [],
    [containerTypes, assetType, sizeTypes],
  );

  const handleCapture = async (
    e: React.ChangeEvent<HTMLInputElement>,
    label: string,
  ) => {
    const files = e.target.files;
    if (!files?.length) return;
    setUploading(true);
    setPendingPhotoLabel(label);
    try {
      const newPhotos: PhotoItem[] = [];
      for (const file of Array.from(files)) {
        const file_base64 = await fileToBase64(file);
        const { url } = await driverAction<{ url: string }>("upload_contamination_photo", {
          folder: "skip-tracker",
          file_name: file.name,
          content_type: file.type || "image/jpeg",
          file_base64,
        });
        if (url) newPhotos.push({ url, label });
      }
      setPhotos((p) => [...p, ...newPhotos]);
      toast.success("Photo added");
    } catch (err) {
      console.error(err);
      toast.error("Failed to upload photo");
    } finally {
      setUploading(false);
      setPendingPhotoLabel(undefined);
      const input = fileInputRefs.current[label];
      if (input) input.value = "";
    }
  };


  const handleSubmit = async () => {
    if (!assetNumber.trim()) {
      toast.error("Enter the skip / RoRo number");
      return;
    }
    if (!assetType) {
      toast.error("Choose Skip or RoRo");
      return;
    }
    if (!containerType) {
      toast.error("Choose a container type");
      return;
    }
    if (!existingBin && photos.length === 0) {
      toast.error("Add at least one photo before saving a new profile");
      return;
    }

    setSubmitting(true);
    try {
      const res = await driverAction<{ points: number }>("submit_skip_tracker", {
        asset_number: assetNumber.trim(),
        asset_type: assetType,
        size: containerType,
        condition,
        repairs_required: repairsRequired,
        repair_notes: repairNotes.trim() || null,
        location: location.trim() || null,
        skiptrak_ticket: ticket.trim() || null,
        photos,
        reporter_name: reporter.name,
        reporter_driver_id: reporter.type === "driver" ? reporter.id : null,
      });
      const pts = res.points ?? 0;
      toast.success(pts > 0 ? `Saved! +${pts} points` : "Saved — no points (profile already complete)");

      onSubmitted();
    } catch (err) {
      toast.error((err as Error).message || "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-28">
      <div className="p-4 border-b-4 border-emerald-500 bg-emerald-500/10">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-muted-foreground mb-3 active:opacity-70"
        >
          <ChevronLeft className="w-5 h-5" />
          <span className="text-sm font-medium">Back</span>
        </button>
        <h1 className="text-[28px] leading-9 font-bold text-foreground">Catalogue a skip or RoRo</h1>
      </div>

      <div className="p-4 space-y-4">
        {/* Step 1 — Skip or RoRo */}
        <div className="space-y-2">
          <Label>Is it a Skip or a RoRo? *</Label>
          <div className="grid grid-cols-2 gap-2">
            {(["skip", "roro"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  if (assetType !== t) {
                    setAssetType(t);
                    setContainerType("");
                  }
                }}
                className={cn(
                  "h-14 rounded-xl text-base font-semibold border-2 transition-colors",
                  assetType === t
                    ? "bg-emerald-500 text-white border-emerald-500"
                    : "bg-background text-muted-foreground border-border",
                )}
              >
                {t === "skip" ? "Skip" : "RoRo"}
              </button>
            ))}
          </div>
        </div>

        {/* Step 2 — what's already catalogued for that type */}
        {assetType && matchingCatalogued.length > 0 && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
            <p className="text-xs font-semibold text-muted-foreground">
              Already catalogued {assetType === "skip" ? "skips" : "RoRos"} — orange ones
              still need more photos / info
            </p>
            <div className="flex flex-wrap gap-1.5">
              {matchingCatalogued.map((i) => {
                const needs = needsMoreInfo(i);
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => setAssetNumber(i.asset_number)}
                  >
                    <Badge
                      variant="secondary"
                      className={cn(
                        "font-mono text-xs",
                        needs && "bg-orange-500 text-white hover:bg-orange-600",
                      )}
                    >
                      {i.asset_number}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </div>
        )}


        {assetType && (
          <div className="space-y-2">
            <Label>Skip / RoRo number</Label>
            <Input
              value={assetNumber}
              onChange={(e) => setAssetNumber(e.target.value.toUpperCase())}
              placeholder={assetType === "roro" ? "e.g. RO74" : "e.g. SK160"}
              className="h-12 text-lg"
              autoCapitalize="characters"
            />
          </div>
        )}

        {/* Step 3 — size (asked for every new entry) */}
        {assetType && !!assetNumber.trim() && (
          <div className="space-y-2">
            <Label>
              {existingBin ? "Container size" : "What size is it? *"}
            </Label>
            <Select
              value={containerType}
              onValueChange={(v) => {
                setContainerType(v);
                setAssetType(containerAssetType(v, sizeTypes));
              }}
            >
              <SelectTrigger className="h-12 text-base">
                <SelectValue
                  placeholder={`Choose ${assetType === "roro" ? "RoRo" : "skip"} size…`}
                />
              </SelectTrigger>
              <SelectContent>
                {(sizeOptions.length ? sizeOptions : containerTypes).map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}


        {existingBin && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Existing details on record
            </p>
            <div className="grid grid-cols-2 gap-y-1 gap-x-3 text-xs">
              <span className="text-muted-foreground">Container type</span>
              <span className="font-medium">{existingBin.size || "—"}</span>
              <span className="text-muted-foreground">Asset type</span>
              <span className="font-medium">
                {existingBin.asset_type === "roro" ? "RoRo" : "Skip"}
              </span>
              <span className="text-muted-foreground">Condition</span>
              <span className="font-medium">{existingBin.condition || "—"}</span>
              <span className="text-muted-foreground">Repairs</span>
              <span className="font-medium">
                {existingBin.repairs_required ? "Yes" : "No"}
              </span>
              <span className="text-muted-foreground">Last location</span>
              <span className="font-medium">{existingBin.last_location || "—"}</span>
              <span className="text-muted-foreground">Last catalogued</span>
              <span className="font-medium">
                {existingBin.last_cataloged_at
                  ? format(new Date(existingBin.last_cataloged_at), "d MMM yyyy")
                  : "—"}
              </span>
              {!!(existingBin.tags || []).length && (
                <>
                  <span className="text-muted-foreground">Tags</span>
                  <span className="font-medium">{existingBin.tags!.join(", ")}</span>
                </>
              )}
            </div>
            {existingPhotos.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Existing photos ({existingPhotos.length})
                </p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {existingPhotos.map((p, idx) => (
                    <div key={idx} className="shrink-0 text-center">
                      <img
                        src={p.url}
                        alt={p.label || `Existing photo ${idx + 1}`}
                        className="w-16 h-16 object-cover rounded-lg border"
                      />
                      {p.label && (
                        <span className="block text-[10px] text-muted-foreground mt-0.5">
                          {p.label}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}


        {existingBin && !earnsPoints && (
          <div className="rounded-lg border border-emerald-500 bg-emerald-500/10 p-3 text-sm text-emerald-700">
            This profile is complete — you can still view and edit it, but no points are
            awarded for changes.
          </div>
        )}


        {topUpTarget && (
          <div className="rounded-lg border border-orange-500 bg-orange-500/10 p-3 text-sm text-orange-700">
            <p className="font-semibold">More info needed on this one — add it and earn points</p>
            <p className="text-xs mt-0.5">Still needed: {missingBits(topUpTarget)}</p>
          </div>
        )}





        <div className="space-y-2">
          <Label>Condition</Label>
          <div className="grid grid-cols-4 gap-2">
            {CONDITIONS.map((c) => (
              <button
                key={c}
                onClick={() => setCondition(c)}
                className={cn(
                  "h-10 rounded-lg text-xs font-semibold border transition-colors",
                  condition === c
                    ? "bg-emerald-500 text-white border-emerald-500"
                    : "bg-background text-muted-foreground border-border",
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => setRepairsRequired((v) => !v)}
          className={cn(
            "w-full flex items-center justify-between rounded-lg border p-3 text-sm font-medium transition-colors",
            repairsRequired
              ? "border-red-500 bg-red-500/10 text-red-700"
              : "border-border bg-background text-foreground",
          )}
        >
          Repairs required
          <span
            className={cn(
              "w-6 h-6 rounded-full flex items-center justify-center",
              repairsRequired ? "bg-red-500 text-white" : "bg-muted",
            )}
          >
            {repairsRequired && <Check className="w-4 h-4" />}
          </span>
        </button>

        {repairsRequired && (
          <Textarea
            value={repairNotes}
            onChange={(e) => setRepairNotes(e.target.value)}
            placeholder="Describe the repairs required…"
            rows={3}
          />
        )}

        <div className="space-y-2">
          <Label>Last known location</Label>
          <Input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Site / yard / customer"
            className="h-12"
          />
        </div>

        <div className="space-y-2">
          <Label>Skiptrak ticket number</Label>
          <Input
            value={ticket}
            onChange={(e) => setTicket(e.target.value)}
            placeholder="e.g. 42718"
            className="h-12"
          />
        </div>

        {/* Photos */}
        <div className="space-y-3">
          <Label>Photos</Label>
          <div className="grid grid-cols-2 gap-3">
            {PHOTO_OPTIONS.map((label) => {
              const labelPhotos = photos
                .map((p, idx) => ({ ...p, idx }))
                .filter((p) => p.label === label);
              return (
                <div key={label} className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{label}</span>
                    {labelPhotos.length > 0 && (
                      <span className="text-xs text-emerald-600 font-medium">{labelPhotos.length}</span>
                    )}
                  </div>
                  {labelPhotos.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {labelPhotos.map((photo) => (
                        <div key={photo.idx} className="relative shrink-0">
                          <img
                            src={photo.url}
                            alt={`${label} photo`}
                            className="w-16 h-16 object-cover rounded-lg border"
                          />
                          <button
                            onClick={() =>
                              setPhotos((p) => p.filter((_, idx) => idx !== photo.idx))
                            }
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Native <label> wrapping the input: Android WebViews block
                      programmatic .click() on file inputs outside a direct user
                      gesture, so the tile itself is the label.
                      No `capture` attribute — the OS picker keeps full resolution. */}
                  <label
                    className={cn(
                      "w-full h-12 flex items-center justify-center gap-2 text-sm font-medium rounded-lg border-2 border-dashed border-border bg-background cursor-pointer active:opacity-70",
                      uploading && "opacity-60 pointer-events-none",
                    )}
                  >
                    <input
                      ref={(el) => {
                        fileInputRefs.current[label] = el;
                      }}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleCapture(e, label)}
                      multiple
                    />
                    {uploading && pendingPhotoLabel === label ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                    {uploading && pendingPhotoLabel === label ? "Uploading…" : "Add"}
                  </label>

                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 inset-x-0 p-4 bg-background border-t border-border space-y-2">
        {!existingBin && photos.length === 0 && (
          <p className="text-xs text-center text-orange-600 font-medium">
            Add at least one photo to save a new profile
          </p>
        )}
        <Button
          onClick={handleSubmit}
          disabled={
            submitting ||
            !assetNumber.trim() ||
            !assetType ||
            !containerType ||
            (!existingBin && photos.length === 0)
          }
          className="w-full h-14 text-lg font-bold bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl gap-2"
        >
          {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
          {existingBin ? "Save Changes" : "Submit Catalogue"}
        </Button>
      </div>

    </div>
  );
};

/* ─── Hub ─── */
const DriverSkipTracker = ({
  reporter,
  userName,
  onLogout,
  nav,
  embedded = false,
  section,
}: {
  reporter: Reporter;
  userName?: string;
  onLogout?: () => void;
  nav?: React.ReactNode;
  embedded?: boolean;
  section?: Tab;
}) => {
  const [cataloguing, setCataloguing] = useState(false);
  const [presetNumber, setPresetNumber] = useState<{ number: string; type: string } | null>(
    null,
  );
  const [tab, setTab] = useState<Tab>("logged");
  const activeTab = embedded ? section ?? tab : tab;
  const [loggedSearch, setLoggedSearch] = useState("");
  const [loggedType, setLoggedType] = useState<"all" | "skip" | "roro">("all");

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["skip-tracker", reporter.name],
    queryFn: async (): Promise<HubData> =>
      driverAction<HubData>("skip_tracker_data", { reporter_name: reporter.name }),
  });

  if (cataloguing) {
    return (
      <SkipTrackerFlow
        reporter={reporter}
        inventory={data?.inventory ?? []}
        containerTypes={data?.containerTypes ?? []}
        sizeTypes={data?.sizeTypes}
        preset={presetNumber}
        onBack={() => {
          setCataloguing(false);
          setPresetNumber(null);
        }}
        onSubmitted={() => {
          setCataloguing(false);
          setPresetNumber(null);
          refetch();
        }}
      />
    );
  }

  const myPoints = data?.myPoints ?? 0;
  const myReports = data?.myReports ?? [];
  const leaderboard = data?.leaderboard ?? [];
  const myRank = leaderboard.findIndex((e) => e.reporter_name === reporter.name);
  const inventory = data?.inventory ?? [];
  const q = loggedSearch.trim().toLowerCase();
  const loggedList = inventory
    .filter((i) => loggedType === "all" || i.asset_type === loggedType)
    .filter(
      (i) =>
        !q ||
        i.asset_number.toLowerCase().includes(q) ||
        (i.last_location || "").toLowerCase().includes(q),
    )
    .sort(numericSort);
  const needsInfoCount = loggedList.filter(needsMoreInfo).length;

  return (
    <div className={cn("bg-background", embedded ? "pb-6" : "min-h-screen pb-24")}>
      {!embedded && (
        <div className="border-b bg-card p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Boxes className="h-6 w-6 text-primary" />
                <h1 className="text-[28px] leading-9 font-bold text-foreground">Skip tracker</h1>
              </div>
              <p className="mt-1 text-base text-muted-foreground">
                {userName ? `${userName} · ` : ""}Catalogue skips & RoRos to earn points
              </p>
            </div>
            {onLogout && (
              <Button variant="ghost" size="icon" onClick={onLogout} className="h-12 w-12 shrink-0 text-muted-foreground">
                <LogOut className="h-5 w-5" />
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="p-4">
        <Card className="border-border">
          <CardContent className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-subtle">
                <Award className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-3xl font-bold text-foreground">{myPoints}</p>
                <p className="text-sm text-muted-foreground">This month's points</p>
              </div>
            </div>
            {myRank >= 0 && (
              <div className="text-right">
                <p className="text-2xl font-bold text-foreground">#{myRank + 1}</p>
                <p className="text-sm text-muted-foreground">Leaderboard</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {(!embedded || activeTab !== "points") && (
        <div className="px-4">
          <Button
          onClick={() => {
            setPresetNumber(null);
            setCataloguing(true);
          }}
          className="driver-primary h-16 w-full gap-3 text-lg"
        >
          <Plus className="w-6 h-6" /> Catalogue a skip or RoRo
        </Button>
        </div>
      )}

      {(!embedded || section === undefined) && (
        <div className="px-4 pt-4">
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted p-1">
            <button
              onClick={() => setTab("logged")}
              className={cn(
                "flex h-12 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold",
                activeTab === "logged" ? "bg-background text-foreground shadow" : "text-muted-foreground",
              )}
            >
              <Boxes className="h-4 w-4" /> Catalogued
            </button>
            <button
              onClick={() => setTab("reports")}
              className={cn(
                "flex h-12 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold",
                activeTab === "reports" ? "bg-background text-foreground shadow" : "text-muted-foreground",
              )}
            >
              <ClipboardList className="h-4 w-4" /> Mine
            </button>
            <button
              onClick={() => setTab("points")}
              className={cn(
                "flex h-12 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold",
                activeTab === "points" ? "bg-background text-foreground shadow" : "text-muted-foreground",
              )}
            >
              <Trophy className="h-4 w-4" /> Leaders
            </button>
          </div>
        </div>
      )}

      <div className="p-4 space-y-3">
        {isLoading && (
          <div className="flex justify-center py-10">
            <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
          </div>
        )}

        {!isLoading && activeTab === "logged" && (
          <>
            <p className="text-xs text-muted-foreground">
              These bins are already on the system — you only earn points for ones not listed
              here.
            </p>
            <Input
              value={loggedSearch}
              onChange={(e) => setLoggedSearch(e.target.value)}
              placeholder="Search bin number or location…"
              className="h-11"
            />
            <div className="grid grid-cols-3 gap-2 p-1 bg-muted rounded-xl">
              {(["all", "skip", "roro"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setLoggedType(t)}
                  className={cn(
                    "h-9 rounded-lg text-xs font-semibold transition-colors",
                    loggedType === t
                      ? "bg-background shadow text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {t === "all" ? "All" : t === "skip" ? "Skips" : "RoRos"}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {loggedList.length} catalogued
              {needsInfoCount > 0 && (
                <span className="text-orange-600 font-semibold">
                  {" "}
                  · {needsInfoCount} need more photos / info
                </span>
              )}
            </p>
            {loggedList.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-10">
                Nothing catalogued yet.
              </p>
            ) : (
              loggedList.map((i) => {
                const needs = needsMoreInfo(i);
                return (
                  <Card
                    key={i.id}
                    className={cn(
                      "cursor-pointer active:opacity-70",
                      needs && "border-orange-500 bg-orange-500/10",
                    )}
                    onClick={() => {
                      setPresetNumber({ number: i.asset_number, type: i.asset_type });
                      setCataloguing(true);
                    }}
                  >
                    <CardContent className="p-3 flex items-center gap-3">
                      {needs ? (
                        <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
                      ) : (
                        <Truck className="w-4 h-4 text-emerald-500 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-foreground truncate">
                          {i.asset_type === "roro" ? "RoRo" : "Skip"} #{i.asset_number}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {[i.condition, i.last_location].filter(Boolean).join(" · ") || "—"}
                        </p>
                        <p
                          className={cn(
                            "text-xs font-medium truncate",
                            needs ? "text-orange-700" : "text-muted-foreground",
                          )}
                        >
                          {needs
                            ? `Needs: ${missingBits(i)} — tap to add & earn points`
                            : "Tap to view or edit (no points)"}
                        </p>
                      </div>

                      {i.last_cataloged_at && (
                        <span className="text-xs text-muted-foreground shrink-0">
                          {format(new Date(i.last_cataloged_at), "d MMM yy")}
                        </span>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </>
        )}

        {!isLoading && activeTab === "reports" && (
          <>
            {myReports.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-10">
                No catalogues yet. Tap "Catalogue a skip or RoRo" to log your first one.
              </p>
            ) : (
              myReports.map((r) => (
                <Card key={r.id}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-foreground truncate flex items-center gap-2">
                        <Truck className="w-4 h-4 text-emerald-500" />
                        {r.asset_type === "roro" ? "RoRo" : "Skip"} #{r.asset_number}
                      </span>
                      {typeof r.points_awarded === "number" && (
                        <span className="text-xs font-semibold text-amber-600 flex items-center gap-1 shrink-0">
                          <Award className="w-3 h-3" /> +{r.points_awarded}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {r.condition && <span>{r.condition}</span>}
                      {r.photos && r.photos.length > 0 && (
                        <span>{r.photos.length} {r.photos.length === 1 ? "photo" : "photos"}</span>
                      )}
                      <span>{format(new Date(r.created_at), "d MMM yyyy")}</span>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </>
        )}

        {!isLoading && activeTab === "points" && (
          <>
            {leaderboard.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-10">
                No points awarded yet this month.
              </p>
            ) : (
              leaderboard.map((e, i) => {
                const isMe = e.reporter_name === reporter.name;
                return (
                  <Card key={e.reporter_name} className={cn(isMe && "border-amber-500 bg-amber-500/5")}>
                    <CardContent className="p-3 flex items-center gap-3">
                      <div
                        className={cn(
                          "w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0",
                          i === 0
                            ? "bg-amber-400 text-white"
                            : i === 1
                            ? "bg-zinc-300 text-zinc-800"
                            : i === 2
                            ? "bg-amber-700 text-white"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {i + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-foreground truncate">
                          {e.reporter_name}{" "}
                          {isMe && <span className="text-xs text-amber-600">(You)</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">{e.reports} {e.reports === 1 ? "catalogue" : "catalogues"}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-foreground">{e.points}</p>
                        <p className="text-xs text-muted-foreground">pts</p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </>
        )}
      </div>
      {nav}
    </div>
  );
};

export default DriverSkipTracker;
