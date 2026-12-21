import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { driverAction, driverPass, fileToBase64 } from "@/lib/driver-api";
import { format, addDays, isToday } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Truck,
  MapPin,
  Clock,
  ChevronRight,
  ChevronLeft,
  Navigation,
  Package,
  AlertTriangle,
  User,
  LogOut,
  Loader2,
  Camera,
  X,
  Check,
  Play,
  Square,
  ImageIcon,
  Phone,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import DriverContaminationFlow from "@/components/driver/DriverContaminationFlow";
import DriverContaminationsHub from "@/components/driver/DriverContaminationsHub";
import DriverSkipTracker from "@/components/driver/DriverSkipTracker";
import { Boxes } from "lucide-react";
import { useDriverLocationTracking } from "@/lib/use-driver-location";
import { SignatureField } from "@/components/SignatureField";
import { downloadWtnPdf } from "@/lib/route-one-wtn";
import { asClassification, type WasteClassification } from "@/components/dwt/WasteClassificationFields";
import {
  driverContainerLabel,
  driverJobTypeLabel,
  driverNavigationAddress,
  driverPalette,
  driverStatus,
  driverStatusLabel,
  driverStopState,
  formatDriverWeight,
  groupDriverStops,
  type DriverJobEntry,
  type DriverStop,
} from "@/lib/driver-jobs";
import { TestBadge, isTestRecord } from "@/lib/test-mode";

/* ─── Types ───────────────────────────────────── */
type JobType = "delivery" | "exchange" | "collection" | "waste_truck" | "wasted_journey" | "waste_out_skip";
type JobStatus = "unassigned" | "assigned" | "in_progress" | "completed" | "query";

interface Driver {
  id: string;
  driver_name: string;
  driver_number: number | null;
  pin: string | null;
  vehicle_id: string | null;
  route_one_vehicles: { registration: string; vehicle_type: string } | null;
}

type AppRole = "driver" | "yard";
type AppView = "jobs" | "me";

interface AppUser {
  id: string;
  name: string;
  role: AppRole;
  driver?: Driver;
}

interface Job {
  id: string;
  job_number: string;
  customer_name: string;
  site_name: string | null;
  site_address: string | null;
  site_address_2: string | null;
  site_postcode: string | null;
  site_contact_name?: string | null;
  site_contact_phone?: string | null;
  scheduled_date?: string | null;
  is_test?: boolean | null;
  job_type: JobType;
  container_type: string | null;
  container_size: string | null;
  waste_type: string | null;
  ewc_code: string | null;
  waste_classification?: WasteClassification | null;
  scheduled_time: string | null;
  status: JobStatus;
  notes: string | null;
  po_number: string | null;
  started_at: string | null;
  completed_at: string | null;
  driver_notes: string | null;
  contamination_type: string | null;
  contamination_notes: string | null;
  vehicle_reg?: string | null;
  customer_signature?: string | null;
  customer_signoff_name?: string | null;
  customer_signoff_at?: string | null;
  disposer_signature?: string | null;
  disposer_name?: string | null;
  disposer_signoff_at?: string | null;
  driver_signature?: string | null;
  driver_signoff_name?: string | null;
}

interface JobPhoto {
  id: string;
  photo_type: string;
  file_path: string;
  file_name: string;
}

/* ─── PIN Login Screen ────────────────────────── */
const DriverLogin = ({ onLogin }: { onLogin: (user: AppUser) => void }) => {
  const [mode, setMode] = useState<AppRole>("driver");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const switchMode = (m: AppRole) => {
    setMode(m);
    setUsername("");
    setPin("");
    setError("");
  };

  const handleLogin = async () => {
    if (!username.trim() || !pin) {
      setError("Enter your username and PIN");
      return;
    }
    setLoading(true);
    setError("");

    if (mode === "driver") {
      const { driver: data } = await driverAction("driver_login", {
        username: username.trim(),
        pin,
      });

      if (data) {
        const user: AppUser = {
          id: data.id,
          name: data.driver_name,
          role: "driver",
          driver: data as Driver,
        };
        localStorage.setItem(
          "driver_session",
          JSON.stringify({ id: data.id, ts: Date.now(), role: "driver" }),
        );
        onLogin(user);
        setLoading(false);
        return;
      }

      // Fallback: staff users assigned a driver login in the Users portal
      const { data: authData } = await supabase.functions.invoke("driver-auth", {
        body: { action: "login", username: username.trim(), pin },
      });

      if (authData?.token) driverPass.set(authData.token);
      if (!authData?.user) {
        setError("Invalid username or PIN");
        setLoading(false);
        return;
      }

      const profileDriver: Driver = {
        id: authData.user.id,
        driver_name: authData.user.name,
        driver_number: authData.user.driver_number,
        pin: null,
        vehicle_id: null,
        route_one_vehicles: null,
      };
      const user: AppUser = {
        id: authData.user.id,
        name: authData.user.name,
        role: "driver",
        driver: profileDriver,
      };
      localStorage.setItem(
        "driver_session",
        JSON.stringify({ id: authData.user.id, ts: Date.now(), role: "driver", src: "profile" }),
      );
      onLogin(user);
    } else {
      const { staff: data } = await driverAction("yard_login", {
        username: username.trim(),
        pin,
      });

      if (!data) {
        setError("Invalid username or PIN");
        setLoading(false);
        return;
      }

      const user: AppUser = { id: data.id, name: data.staff_name, role: "yard" };
      localStorage.setItem(
        "driver_session",
        JSON.stringify({ id: data.id, ts: Date.now(), role: "yard" }),
      );
      onLogin(user);
    }
    setLoading(false);
  };

  const handlePinButton = (digit: string) => {
    if (pin.length < 6) setPin((p) => p + digit);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-7">
        <div className="text-center space-y-2">
          <div className="mb-2 inline-flex h-20 w-20 items-center justify-center rounded-2xl bg-primary-subtle">
            {mode === "driver" ? (
              <Truck className="h-10 w-10 text-primary" />
            ) : (
              <User className="h-10 w-10 text-primary" />
            )}
          </div>
          <h1 className="text-3xl font-bold text-foreground">WasteOne Driver</h1>
          <p className="text-lg text-muted-foreground">{mode === "driver" ? "Driver sign in" : "Yard staff sign in"}</p>
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
          {(["driver", "yard"] as AppRole[]).map((m) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              className={cn(
                "h-12 rounded-lg text-base font-semibold",
                mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {m === "driver" ? "Driver" : "Yard Staff"}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          <label className="text-sm font-medium text-muted-foreground">Username</label>
          <Input
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter username"
            className="h-14 border-border bg-card text-center text-xl text-foreground placeholder:text-muted-foreground"
          />
        </div>


        <div className="space-y-3">
          <label className="text-sm font-medium text-muted-foreground">PIN</label>
          <div className="flex justify-center gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={cn(
                  "w-14 h-14 rounded-xl border-2 flex items-center justify-center text-2xl font-bold",
                  pin.length > i
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-border bg-card text-muted-foreground"
                )}
              >
                {pin.length > i ? "●" : ""}
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((key) => (
            <Button
              key={key || "empty"}
              variant="ghost"
              disabled={key === ""}
              onClick={() => {
                if (key === "⌫") setPin((p) => p.slice(0, -1));
                else if (key !== "") handlePinButton(key);
              }}
              className={cn(
                "h-16 text-2xl font-semibold rounded-xl",
                key === ""
                  ? "invisible"
                  : key === "⌫"
                  ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                  : "bg-card text-foreground hover:bg-muted"
              )}
            >
              {key}
            </Button>
          ))}
        </div>

        {error && (
          <div className="flex items-center justify-center gap-2 text-sm text-destructive">
            <AlertTriangle className="w-4 h-4" />
            {error}
          </div>
        )}

        <Button
          onClick={handleLogin}
          disabled={loading || !username.trim() || !pin}
          className="driver-primary h-16 w-full text-xl"
        >
          {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : "Sign In"}
        </Button>
      </div>
    </div>
  );
};

/* ─── Photo Capture Component ─────────────────── */
const PhotoCapture = ({
  jobId,
  photoType,
  label,
}: {
  jobId: string;
  photoType: string;
  label: string;
}) => {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const { data: photos = [] } = useQuery({
    queryKey: ["job-photos", jobId, photoType],
    queryFn: async () => {
      const { photos } = await driverAction("list_job_photos", { job_id: jobId, photo_type: photoType });
      return (photos || []) as JobPhoto[];
    },
  });

  const handleCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) return;
    setUploading(true);

    try {
      for (const file of Array.from(files)) {
        const file_base64 = await fileToBase64(file);
        await driverAction("add_job_photo", {
          job_id: jobId,
          photo_type: photoType,
          file_name: file.name,
          content_type: file.type || "image/jpeg",
          file_base64,
        });
      }

      queryClient.invalidateQueries({ queryKey: ["job-photos", jobId, photoType] });
      toast.success(`${label} photo captured`);
    } catch (err) {
      console.error("Photo upload error:", err);
      toast.error("Failed to upload photo");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDelete = async (photo: JobPhoto) => {
    await driverAction("delete_job_photo", { id: photo.id, file_path: photo.file_path });
    queryClient.invalidateQueries({ queryKey: ["job-photos", jobId, photoType] });
    toast.success("Photo removed");
  };

  const getPublicUrl = (path: string) => {
    const { data } = supabase.storage.from("route-one-photos").getPublicUrl(path);
    return data.publicUrl;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm text-foreground">{label}</h3>
        <Badge variant="secondary" className="text-xs">
          {photos.length} photo{photos.length !== 1 ? "s" : ""}
        </Badge>
      </div>

      {/* Photo thumbnails */}
      {photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {photos.map((photo) => (
            <div key={photo.id} className="relative shrink-0">
              <img
                src={getPublicUrl(photo.file_path)}
                alt={photo.file_name}
                className="w-20 h-20 object-cover rounded-lg border"
              />
              <button
                onClick={() => handleDelete(photo)}
                className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Capture button */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleCapture}
        multiple
      />
      <Button
        variant="outline"
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        className="w-full h-14 text-base gap-3 rounded-xl border-dashed border-2"
      >
        {uploading ? (
          <Loader2 className="w-5 h-5 animate-spin" />
        ) : (
          <Camera className="w-5 h-5" />
        )}
        {uploading ? "Uploading..." : `Take ${label} Photo`}
      </Button>
    </div>
  );
};


/* ─── Stop cards: site first, with the RouteOne job palette ─── */
const navigateToJob = (job: DriverJobEntry["job"]) => {
  const address = driverNavigationAddress(job);
  if (address) {
    window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, "_blank");
  }
};

const DriverStatusChip = ({ state }: { state: ReturnType<typeof driverStopState> }) => (
  <span className="driver-status" data-status={state}>
    {driverStatusLabel(state)}
  </span>
);

const DriverStopCard = ({
  stop,
  isNext,
  onOpen,
}: {
  stop: DriverStop;
  isNext: boolean;
  onOpen: (entry: DriverJobEntry) => void;
}) => {
  const state = driverStopState(stop);
  const first = stop.entries[0];
  const header = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {isNext && <span className="text-sm font-bold uppercase tracking-wide text-primary">Next</span>}
          <span className="driver-job-tag">{stop.summary}</span>
          {isTestRecord(first.job) && <TestBadge />}
        </div>
        <h3 className="mt-2 text-[22px] font-bold leading-7 text-foreground">{stop.site}</h3>
        <p className="mt-1 text-base text-muted-foreground">
          {[stop.customer, stop.postcode].filter(Boolean).join(" · ")}
        </p>
        {stop.address && <p className="mt-1 text-sm text-muted-foreground">{stop.address}</p>}
      </div>
      <DriverStatusChip state={state} />
    </div>
  );

  return (
    <Card data-job-palette={stop.palette} data-next={isNext} className="driver-job-card">
      <CardContent className="p-4">
        {stop.entries.length === 1 ? (
          <button type="button" onClick={() => onOpen(first)} className="block w-full text-left">
            {header}
          </button>
        ) : (
          header
        )}

        {stop.entries.length === 1 ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted-foreground">
            {first.job.container_type && (
              <span className="inline-flex items-center gap-1.5">
                <Package className="h-4 w-4" />
                {driverContainerLabel(first.job)}
              </span>
            )}
            {formatDriverWeight(first.job.weight_t) && <span>{formatDriverWeight(first.job.weight_t)}</span>}
            {first.job.scheduled_time && <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4" />{first.job.scheduled_time}</span>}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {stop.entries.map((entry) => (
              <button
                type="button"
                key={`${entry.source}:${entry.job.id || entry.job.job_number}`}
                onClick={() => onOpen(entry)}
                className="driver-stop-entry"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">
                    {driverJobTypeLabel(entry.job)} · {driverContainerLabel(entry.job) || "Job"}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    #{entry.job.job_number || "—"}{formatDriverWeight(entry.job.weight_t) ? ` · ${formatDriverWeight(entry.job.weight_t)}` : ""}
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        )}

        {isNext && (
          <Button
            type="button"
            onClick={() => navigateToJob(first.job)}
            disabled={!driverNavigationAddress(first.job)}
            className="driver-primary mt-4 w-full gap-2 text-lg"
          >
            <Navigation className="h-5 w-5" /> Navigate
          </Button>
        )}
        {!isNext && stop.entries.length === 1 && (
          <div className="mt-3 flex items-center justify-end text-sm font-semibold text-muted-foreground">
            Open job <ChevronRight className="ml-1 h-4 w-4" />
          </div>
        )}
      </CardContent>
    </Card>
  );
};

/* ─── Job Detail Screen ───────────────────────── */
const DriverJobDetail = ({
  job: initialJob,
  driverId,
  driverName,
  onBack,
  onJobUpdated,
  nav,
}: {
  job: Job;
  driverId: string;
  driverName: string;
  onBack: () => void;
  onJobUpdated: () => void;
  nav?: React.ReactNode;
}) => {
  const queryClient = useQueryClient();
  const [job, setJob] = useState(initialJob);
  const [driverNotes, setDriverNotes] = useState(job.driver_notes || "");
  const [showContamination, setShowContamination] = useState(false);
  const [updating, setUpdating] = useState(false);
  const isWasteOut = job.job_type === "waste_out_skip";
  const [customerSig, setCustomerSig] = useState<string | null>((isWasteOut ? job.disposer_signature : job.customer_signature) || null);
  const [customerSigName, setCustomerSigName] = useState((isWasteOut ? job.disposer_name : job.customer_signoff_name) || "");
  const [driverSig, setDriverSig] = useState<string | null>(job.driver_signature || null);
  const [vehicleReg, setVehicleReg] = useState(job.vehicle_reg || "");
  const [classification, setClassification] = useState<WasteClassification>(asClassification(job.waste_classification));

  const palette = driverPalette(job);
  const isAssigned = job.status === "assigned";
  const isInProgress = job.status === "in_progress";
  const isCompleted = job.status === "completed";

  const handleNavigate = () => {
    const address = driverNavigationAddress(job);
    if (address) {
      window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, "_blank");
    }
  };

  const updateJobStatus = async (
    status: JobStatus,
    extra: Record<string, any> = {}
  ) => {
    setUpdating(true);
    try {
      await driverAction("update_job_status", { job_id: job.id, status, extra });


      setJob((prev) => ({ ...prev, status, ...extra }));
      onJobUpdated();
      toast.success(
        status === "in_progress"
          ? "Job started"
          : status === "completed"
          ? "Job completed"
          : status === "query"
          ? "Job flagged as query"
          : "Job updated"
      );
    } catch (err) {
      console.error("Update error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to update job");
    } finally {
      setUpdating(false);
    }
  };

  const handleStartJob = () => {
    updateJobStatus("in_progress", { started_at: new Date().toISOString() });
  };

  const handleCompleteJob = () => {
    updateJobStatus("completed", {
      completed_at: new Date().toISOString(),
      driver_notes: driverNotes.trim() || null,
      vehicle_reg: vehicleReg.trim() || null,
      ...(isWasteOut ? {
        disposer_signature: customerSig,
        disposer_name: customerSigName.trim() || null,
        disposer_signoff_at: customerSig ? new Date().toISOString() : null,
      } : {
        customer_signature: customerSig,
        customer_signoff_name: customerSigName.trim() || null,
        customer_signoff_at: customerSig ? new Date().toISOString() : null,
      }),
      driver_signature: driverSig,
      driver_signoff_name: driverName || null,
      waste_classification: classification,
    });
  };

  const handleContaminationSubmitted = (wasteTypeName: string) => {
    setShowContamination(false);
    updateJobStatus("query", {
      contamination_type: wasteTypeName,
      query_reason: `Contamination: ${wasteTypeName}`,
      driver_notes: driverNotes.trim() || null,
    });
    onBack();
  };

  const handleWastedJourney = () => {
    updateJobStatus("query", {
      query_reason: "Wasted Journey",
      driver_notes: driverNotes.trim() || null,
    });
  };

  if (showContamination) {
    return (
      <DriverContaminationFlow
        job={{
          id: job.id,
          job_number: job.job_number,
          customer_name: job.customer_name,
          site_name: job.site_name,
          site_postcode: job.site_postcode,
          container_type: job.container_type,
          po_number: job.po_number,
          waste_description: job.waste_type,
        }}
        reporter={{ id: driverId, name: driverName, type: "driver" }}
        onBack={() => setShowContamination(false)}
        onSubmitted={handleContaminationSubmitted}
      />
    );
  }


  return (
    <div data-job-palette={palette} className="min-h-screen bg-background pb-24">
      {/* Site-first field-mode header */}
      <div className="driver-header p-4">
        <button onClick={onBack} className="flex min-h-12 items-center gap-2 text-base text-muted-foreground active:opacity-70">
          <ChevronLeft className="w-5 h-5" />
          <span className="font-medium">Back to jobs</span>
        </button>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="driver-job-tag">{driverJobTypeLabel(job)}</span>
          <DriverStatusChip state={driverStatus(job)} />
          {isTestRecord(job) && <TestBadge />}
          <span className="text-sm text-muted-foreground">#{job.job_number}</span>
        </div>
        <h1 className="mt-3 text-[28px] leading-9 font-bold text-foreground">{job.site_name || job.customer_name}</h1>
        <p className="mt-1 text-base text-muted-foreground">{job.customer_name}</p>
      </div>

      <div className="p-4 space-y-4">
        {/* Site address and access details */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">Where to go</h2>
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                {job.site_name && <p className="text-lg font-semibold text-foreground">{job.site_name}</p>}
                {job.site_address && <p className="text-base text-muted-foreground">{job.site_address}</p>}
                {job.site_address_2 && <p className="text-base text-muted-foreground">{job.site_address_2}</p>}
                {job.site_postcode && <p className="text-base text-muted-foreground">{job.site_postcode}</p>}
              </div>
            </div>
            {(job.site_contact_name || job.site_contact_phone) && (
              <div className="flex items-start gap-3 border-t pt-3">
                <Phone className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-sm text-muted-foreground">Site contact</p>
                  <p className="text-base font-semibold text-foreground">{job.site_contact_name || "Site contact"}</p>
                  {job.site_contact_phone && <a className="text-base text-primary underline" href={`tel:${job.site_contact_phone}`}>{job.site_contact_phone}</a>}
                </div>
              </div>
            )}
            {job.notes && (
              <div className="rounded-lg bg-warning-subtle p-3 text-warning-text">
                <p className="text-sm font-bold">Access notes</p>
                <p className="mt-1 text-base">{job.notes}</p>
              </div>
            )}
            <Button
              variant="outline"
              onClick={handleNavigate}
              className="driver-secondary w-full gap-2 text-base"
              disabled={!job.site_postcode && !job.site_address && !job.site_name}
            >
              <Navigation className="h-5 w-5" /> Navigate
            </Button>
            {isAssigned && (
              <Button onClick={handleStartJob} disabled={updating} className="driver-primary w-full gap-2 text-lg">
                {updating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
                I've arrived
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Job Info */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Job details</h2>
            <div className="grid grid-cols-2 gap-3">
              {job.container_type && (
                <InfoItem label="Container" value={driverContainerLabel(job)} />
              )}
              {job.waste_type && <InfoItem label="Waste type" value={job.waste_type} />}
              {job.ewc_code && <InfoItem label="EWC code" value={job.ewc_code} />}
              {job.po_number && <InfoItem label="PO number" value={job.po_number} />}
              {job.scheduled_time && <InfoItem label="Scheduled" value={job.scheduled_time} />}
            </div>
            {(classification.hazardous || classification.contains_pops) && (
              <div className="border-t border-border pt-3 space-y-1 text-sm">
                <p className="font-semibold text-destructive">{classification.hazardous ? "Hazardous waste" : "POPs waste"}{classification.hazardous && classification.contains_pops ? " · Contains POPs" : ""}</p>
                {classification.special_handling && <p>{classification.special_handling}</p>}
                {classification.recovery_code && <p>Recovery / disposal: {classification.recovery_code}</p>}
              </div>
            )}
          </CardContent>
        </Card>

        {/* A real problem is available without competing with the main job action. */}
        {!isCompleted && (
          <Button
            variant="outline"
            onClick={() => setShowContamination(true)}
            className="driver-secondary w-full gap-2 border-destructive/30 text-destructive hover:bg-destructive/5"
          >
            <AlertTriangle className="h-5 w-5" /> Report contamination
          </Button>
        )}



        {/* ── In Progress / Completion Section ── */}
        {(isInProgress || isCompleted) && (
          <>
            {/* Photos */}
            <Card>
              <CardContent className="p-4 space-y-5">
                <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Photos
                </h2>
                <PhotoCapture jobId={job.id} photoType="before" label="Before" />
                <div className="border-t" />
                <PhotoCapture jobId={job.id} photoType="after" label="After" />
                <div className="border-t" />
                <PhotoCapture jobId={job.id} photoType="contamination" label="Contamination" />
                <div className="border-t" />
                <PhotoCapture
                  jobId={job.id}
                  photoType="third_party_ticket"
                  label="Third party ticket"
                />
                <p className="text-xs text-muted-foreground -mt-2">
                  Photograph any 3rd party weighbridge ticket for this load.
                </p>
              </CardContent>
            </Card>

            {/* Driver notes */}
            {!isCompleted && (
              <Card>
                <CardContent className="p-4 space-y-3">
                  <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Driver notes</h2>
                  <Textarea
                    value={driverNotes}
                    onChange={(e) => setDriverNotes(e.target.value)}
                    placeholder="Add any notes about this job..."
                    className="min-h-[80px] rounded-xl text-base"
                  />
                </CardContent>
              </Card>
            )}

            {/* Waste Transfer Note sign-off */}
            {!isCompleted && (
              <Card>
                <CardContent className="p-4 space-y-4">
                  <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">
                    Transfer note sign-off
                  </h2>
                  {(classification.hazardous || classification.contains_pops) && (
                    <div className="space-y-2 rounded-md border border-border p-3">
                      <p className="text-sm font-semibold">Waste paperwork</p>
                      {classification.hazardous && <><Input aria-label="Consignment note code" placeholder="Consignment note code (ABCDEF/12345)" value={classification.consignment_code ?? ""} onChange={(e) => setClassification((p) => ({ ...p, consignment_code: e.target.value.toUpperCase() }))} /><Input aria-label="Reason for missing consignment note" placeholder="Or reason no consignment note was provided" value={classification.missing_consignment_reason ?? ""} onChange={(e) => setClassification((p) => ({ ...p, missing_consignment_reason: e.target.value }))} /></>}
                      <Input aria-label="Number of waste items" type="number" min="0" placeholder="Number of items (if applicable)" value={classification.units ?? ""} onChange={(e) => setClassification((p) => ({ ...p, units: e.target.value }))} />
                      {classification.hazardous && !classification.consignment_code?.trim() && !classification.missing_consignment_reason?.trim() && <p className="text-xs text-destructive">Enter a consignment code or a reason why none was provided.</p>}
                      {!!classification.consignment_code && !/^[A-Z0-9]{6}\/[A-Z0-9]{5}$/.test(classification.consignment_code.trim()) && <p className="text-xs text-destructive">Check the consignment code format (ABCDEF/12345).</p>}
                    </div>
                  )}
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Vehicle registration</p>
                    <Input
                      value={vehicleReg}
                      onChange={(e) => setVehicleReg(e.target.value.toUpperCase())}
                      placeholder="e.g. FJ18 FDM"
                      className="h-12 rounded-xl text-base font-mono"
                    />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">{isWasteOut ? "Disposal site print name" : "Customer print name"}</p>
                    <Input
                      value={customerSigName}
                      onChange={(e) => setCustomerSigName(e.target.value)}
                      placeholder="Who signed on site"
                      className="h-12 rounded-xl text-base"
                    />
                  </div>
                  <SignatureField
                    label={isWasteOut ? "Disposal site signature" : "Customer signature"}
                    value={customerSig}
                    onChange={setCustomerSig}
                    hint="Signed on site — added to the waste transfer note."
                  />
                  <SignatureField label="Driver signature" value={driverSig} onChange={setDriverSig} />

                  <Button
                    onClick={handleCompleteJob}
                    disabled={updating || (!!classification.hazardous && !classification.consignment_code?.trim() && !classification.missing_consignment_reason?.trim()) || (!!classification.consignment_code && !/^[A-Z0-9]{6}\/[A-Z0-9]{5}$/.test(classification.consignment_code.trim()))}
                    className="driver-primary h-16 w-full gap-3 text-xl"
                  >
                    {updating ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <Check className="w-6 h-6" />
                    )}
                    Complete job
                  </Button>
                </CardContent>
              </Card>
            )}
          </>
        )}

        {/* Completed info */}
        {isCompleted && (
          <Card className="border-emerald-500/30 bg-emerald-500/5">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-600 font-bold">
                <Check className="w-5 h-5" />
                Job completed
              </div>
              {job.completed_at && (
                <p className="text-sm text-muted-foreground">
                  Completed at {format(new Date(job.completed_at), "HH:mm 'on' d MMM yyyy")}
                </p>
              )}
              {job.driver_notes && (
                <div className="pt-2 border-t">
                  <p className="text-xs text-muted-foreground font-medium mb-1">Driver notes</p>
                  <p className="text-sm text-foreground">{job.driver_notes}</p>
                </div>
              )}
              {job.contamination_type && (
                <div className="pt-2 border-t">
                  <div className="flex items-center gap-2 text-red-500 font-semibold text-sm mb-1">
                    <AlertTriangle className="w-4 h-4" />
                    Contamination: {job.contamination_type}
                  </div>
                  {job.contamination_notes && (
                    <p className="text-sm text-muted-foreground">{job.contamination_notes}</p>
                  )}
                </div>
              )}
              {(isWasteOut ? job.disposer_signature : job.customer_signature) && (
                <div className="pt-2 border-t">
                  <p className="text-xs text-muted-foreground font-medium mb-1">
                    {isWasteOut ? "Disposal site sign-off" : "Customer sign-off"}{(isWasteOut ? job.disposer_name : job.customer_signoff_name) ? ` — ${isWasteOut ? job.disposer_name : job.customer_signoff_name}` : ""}
                  </p>
                  <img
                    src={(isWasteOut ? job.disposer_signature : job.customer_signature) || undefined}
                    alt={isWasteOut ? "Disposal site signature" : "Customer signature"}
                    className="h-16 rounded border bg-white object-contain"
                  />
                </div>
              )}
              <Button
                variant="outline"
                className="w-full h-12 rounded-xl gap-2 mt-2"
                onClick={() => downloadWtnPdf({ ...job, driver_name: driverName })}
              >
                Download waste transfer note
              </Button>
            </CardContent>
          </Card>
        )}

        {/* ── Secondary action ── */}
        <div className="space-y-3">
          {isInProgress && (
            <Button
              onClick={handleWastedJourney}
              disabled={updating}
              variant="outline"
              className="driver-secondary w-full gap-2 border-destructive/30 text-destructive hover:bg-destructive/5"
            >
              <Square className="h-5 w-5" /> Wasted journey
            </Button>
          )}
        </div>
        {nav}
      </div>
    </div>
  );
};

const InfoItem = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="text-sm font-medium text-muted-foreground">{label}</p>
    <p className="text-base font-semibold text-foreground">{value}</p>
  </div>
);


/* ─── Skiptrak photos + signatures ────────────── */
const SkiptrakCaptureCard = ({
  job,
  driverId,
  driverName,
}: {
  job: any;
  driverId: string;
  driverName: string;
}) => {
  const [linkedJobId, setLinkedJobId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [customerSig, setCustomerSig] = useState<string | null>(null);
  const [customerSigName, setCustomerSigName] = useState("");
  const [driverSig, setDriverSig] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState(false);

  const prepare = async () => {
    setPreparing(true);
    try {
      const { job: linked } = await driverAction("ensure_skiptrak_job", {
        job_number: String(job.job_number || ""),
        driver_id: driverId,
        customer: job.customer,
        site: job.site,
        container_type: job.container_type,
        waste_description: job.waste_description,
        vehicle_registration: job.vehicle_registration,
        job_date: job.job_date,
        movement_type: job.movement_type,
      });
      setLinkedJobId(linked.id);
      setCustomerSig(linked.customer_signature || null);
      setCustomerSigName(linked.customer_signoff_name || "");
      setDriverSig(linked.driver_signature || null);
      setCompleted(linked.status === "completed");
    } catch (err) {
      console.error(err);
      toast.error("Couldn't open capture for this ticket");
    } finally {
      setPreparing(false);
    }
  };

  const saveSignatures = async () => {
    if (!linkedJobId) return;
    setSaving(true);
    try {
      await driverAction("update_job_status", {
        job_id: linkedJobId,
        status: "in_progress",
        extra: {
          customer_signature: customerSig,
          customer_signoff_name: customerSigName.trim() || null,
          customer_signoff_at: customerSig ? new Date().toISOString() : null,
          driver_signature: driverSig,
          driver_signoff_name: driverName || null,
        },
      });
      toast.success("Signatures saved");
    } catch (err) {
      console.error(err);
      toast.error("Failed to save signatures");
    } finally {
      setSaving(false);
    }
  };

  const completeSkiptrakJob = async () => {
    if (!linkedJobId) return;
    setSaving(true);
    try {
      await driverAction("update_job_status", {
        job_id: linkedJobId,
        status: "completed",
        extra: {
          customer_signature: customerSig,
          customer_signoff_name: customerSigName.trim() || null,
          customer_signoff_at: customerSig ? new Date().toISOString() : null,
          driver_signature: driverSig,
          driver_signoff_name: driverName || null,
          completed_at: new Date().toISOString(),
        },
      });
      setCompleted(true);
      toast.success("Job completed");
    } catch (err) {
      console.error(err);
      toast.error("Failed to complete job");
    } finally {
      setSaving(false);
    }
  };

  if (completed) {
    return (
      <Card className="border-primary/30 bg-primary-subtle">
        <CardContent className="flex items-center gap-3 p-4 text-foreground">
          <Check className="h-6 w-6 text-primary" />
          <p className="text-lg font-semibold">Job completed</p>
        </CardContent>
      </Card>
    );
  }

  if (!linkedJobId) {
    return (
      <Card>
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Photos &amp; signatures
          </h2>
          <p className="text-base text-muted-foreground">
            Capture site photos and on-site sign-off against this ticket.
          </p>
          <Button
            onClick={prepare}
            disabled={preparing}
            className="driver-primary w-full gap-2 text-base"
          >
            <Camera className="h-5 w-5" />
            {preparing ? "Opening…" : "Add photos & signatures"}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Photos</h2>
        <PhotoCapture jobId={linkedJobId} photoType="before" label="Before" />
        <PhotoCapture jobId={linkedJobId} photoType="after" label="After" />
        <PhotoCapture jobId={linkedJobId} photoType="contamination" label="Contamination" />
        <PhotoCapture jobId={linkedJobId} photoType="third_party_ticket" label="Third party ticket" />

        <div className="pt-2 border-t space-y-3">
          <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Sign-off</h2>
          <div>
            <p className="text-xs text-muted-foreground mb-1">Customer print name</p>
            <Input
              value={customerSigName}
              onChange={(e) => setCustomerSigName(e.target.value)}
              placeholder="Who signed on site"
              className="h-12 rounded-xl text-base"
            />
          </div>
          <SignatureField label="Customer signature" value={customerSig} onChange={setCustomerSig} />
          <SignatureField label="Driver signature" value={driverSig} onChange={setDriverSig} />
          <Button
            onClick={saveSignatures}
            disabled={saving}
            className="driver-secondary w-full text-base"
          >
            {saving ? "Saving…" : "Save signatures"}
          </Button>
          <Button
            onClick={completeSkiptrakJob}
            disabled={saving}
            className="driver-primary h-16 w-full gap-3 text-xl"
          >
            {saving ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Check className="w-6 h-6" />
            )}
            Complete Job
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};

/* ─── Skiptrak Job Detail ─────────────────────── */

const SkiptrakJobDetailView = ({
  job,
  driverId,
  driverName,
  onBack,
  nav,
}: {
  job: any;
  driverId: string;
  driverName: string;
  onBack: () => void;
  nav?: React.ReactNode;
}) => {
  const [showContamination, setShowContamination] = useState(false);

  const handleNavigate = () => {
    const address = job.postcode ? `${job.site || ""} ${job.postcode}`.trim() : job.site || "";
    if (address) {
      window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, "_blank");
    }
  };

  if (showContamination) {
    return (
      <DriverContaminationFlow
        job={{
          id: String(job.id || `skiptrak-${job.job_number}`),
          job_number: String(job.job_number || ""),
          customer_name: job.customer || "Unknown",
          site_name: job.site || null,
          site_postcode: null,
          container_type: job.container_type || null,
          po_number: job.po_number || null,
          order_number: job.order_number || null,
          job_date: job.job_date || null,
          waste_description: job.waste_description || null,
          weight_t: job.weight_t ?? null,
          vehicle_reg: job.vehicle_registration || null,
        }}
        reporter={{ id: driverId, name: driverName, type: "driver" }}
        onBack={() => setShowContamination(false)}
        onSubmitted={() => onBack()}
      />
    );
  }

  return (
    <div data-job-palette={driverPalette(job)} className="min-h-screen bg-background pb-24">
      <div className="driver-header p-4">
        <button onClick={onBack} className="flex min-h-12 items-center gap-2 text-base text-muted-foreground active:opacity-70">
          <ChevronLeft className="w-5 h-5" />
          <span className="font-medium">Back to jobs</span>
        </button>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="driver-job-tag">{driverJobTypeLabel(job)}</span>
          <DriverStatusChip state={driverStatus(job)} />
          <span className="text-sm text-muted-foreground">#{job.job_number}</span>
        </div>
        <h1 className="mt-3 text-[28px] leading-9 font-bold text-foreground">{job.site || job.customer || "Unknown site"}</h1>
        <p className="mt-1 text-base text-muted-foreground">{job.customer || "Unknown customer"}</p>
      </div>
      <div className="p-4 space-y-4">
        <Card>
          <CardContent className="p-4 space-y-3">
            <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Location</h2>
            {job.site && (
              <div className="flex items-start gap-3">
                <MapPin className="w-5 h-5 text-muted-foreground mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">{job.site}</p>
                  {job.postcode && <p className="text-sm text-muted-foreground font-mono">{job.postcode}</p>}
                </div>
              </div>
            )}
            {job.tipping_location && (
              <div className="flex items-start gap-3">
                <Navigation className="w-5 h-5 text-muted-foreground mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Tipping location</p>
                  <p className="font-semibold text-foreground">{job.tipping_location}</p>
                </div>
              </div>
            )}
            <Button
              variant="outline"
              onClick={handleNavigate}
              className="driver-secondary w-full gap-2 text-base"
              disabled={!job.site}
            >
              <Navigation className="h-5 w-5" /> Navigate
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-3">
            <h2 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Job details</h2>
            <div className="grid grid-cols-2 gap-3">
              {job.movement_type && <InfoItem label="Movement" value={job.movement_type} />}
              {job.container_type && <InfoItem label="Container" value={job.container_type} />}
              {job.waste_description && <InfoItem label="Waste" value={job.waste_description} />}
              {formatDriverWeight(job.weight_t) && <InfoItem label="Weight" value={formatDriverWeight(job.weight_t)} />}
              {job.vehicle_registration && <InfoItem label="Vehicle" value={job.vehicle_registration} />}
              {job.job_date && <InfoItem label="Date" value={format(new Date(`${job.job_date}T12:00:00`), "EEE d MMM")} />}
            </div>
          </CardContent>
        </Card>
        <SkiptrakCaptureCard job={job} driverId={driverId} driverName={driverName} />
        <Button
          onClick={() => setShowContamination(true)}
          variant="outline"
          className="driver-secondary w-full gap-2 border-destructive/30 text-destructive hover:bg-destructive/5"
        >
          <AlertTriangle className="h-5 w-5" /> Report contamination
        </Button>
        {nav}
      </div>
    </div>
  );
};

/* ─── Bottom Navigation ───────────────────────── */
const BottomNav = ({
  view,
  setView,
  role,
}: {
  view: AppView;
  setView: (v: AppView) => void;
  role: AppRole;
}) => {
  const items: { key: AppView; label: string; Icon: typeof Truck }[] =
    role === "yard"
      ? [{ key: "me", label: "Me", Icon: User }]
      : [
          { key: "jobs", label: "Jobs", Icon: Truck },
          { key: "me", label: "Me", Icon: User },
        ];
  return (
    <nav className="driver-bottom-nav fixed inset-x-0 bottom-0 z-40" aria-label="Driver app">
      <div className={cn("grid", items.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
        {items.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setView(key)}
            aria-current={view === key ? "page" : undefined}
            className={cn(
              "flex min-h-16 flex-col items-center justify-center gap-1 text-sm font-semibold",
              view === key ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
};

/* ─── Jobs Dashboard ──────────────────────────── */
const DriverDashboard = ({
  driver,
  onLogout,
  nav,
}: {
  driver: Driver;
  onLogout: () => void;
  nav?: React.ReactNode;
}) => {
  const queryClient = useQueryClient();
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [selectedSkiptrakJob, setSelectedSkiptrakJob] = useState<any | null>(null);
  const [viewDate, setViewDate] = useState(new Date());
  const today = format(viewDate, "yyyy-MM-dd");
  const viewingToday = isToday(viewDate);

  const { data: jobs = [], isLoading } = useQuery({
    queryKey: ["driver-jobs", driver.id, today],
    queryFn: async () => {
      const { jobs } = await driverAction("list_jobs", { date: today });
      return (jobs || []) as Job[];
    },
    refetchInterval: 30000,
  });

  // Imported jobs stay read-only until the driver opens their existing capture flow.
  const { data: skiptrakJobs = [] } = useQuery({
    queryKey: ["driver-skiptrak-jobs", driver.driver_name, today],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("driver-jobs", {
        body: { token: driverPass.get(), date: today },
      });
      if (error) throw error;
      return (data?.jobs ?? []) as any[];
    },
    refetchInterval: 60000,
  });

  const routeJobNumbers = new Set(
    jobs.map((j: any) => String(j.job_number ?? "").trim().toUpperCase()).filter(Boolean),
  );
  const visibleSkiptrakJobs = skiptrakJobs.filter(
    (sj: any) => !routeJobNumbers.has(String(sj.job_number ?? "").trim().toUpperCase()),
  );

  const handleJobUpdated = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["driver-jobs", driver.id, today] });
    queryClient.invalidateQueries({ queryKey: ["driver-skiptrak-jobs", driver.driver_name, today] });
  }, [queryClient, driver.id, driver.driver_name, today]);

  if (selectedSkiptrakJob) {
    return (
      <SkiptrakJobDetailView
        job={selectedSkiptrakJob}
        driverId={driver.id}
        driverName={driver.driver_name}
        onBack={() => {
          setSelectedSkiptrakJob(null);
          handleJobUpdated();
        }}
        nav={nav}
      />
    );
  }

  if (selectedJob) {
    return (
      <DriverJobDetail
        job={selectedJob}
        driverId={driver.id}
        driverName={driver.driver_name}
        onBack={() => {
          setSelectedJob(null);
          handleJobUpdated();
        }}
        onJobUpdated={handleJobUpdated}
        nav={nav}
      />
    );
  }

  const entries: DriverJobEntry[] = [
    ...jobs.map((job) => ({ source: "routeone" as const, job })),
    ...visibleSkiptrakJobs.map((job: any) => ({ source: "skiptrak" as const, job })),
  ];
  const stops = groupDriverStops(entries);
  const nextStop = stops.find((stop) => stop.inProgress) || stops.find((stop) => !stop.done);
  const otherStops = stops.filter((stop) => stop !== nextStop);
  const totalJobs = entries.length;
  const completedCount = entries.filter((entry) => entry.job.status === "completed").length;

  const openEntry = (entry: DriverJobEntry) => {
    if (entry.source === "routeone") setSelectedJob(entry.job as unknown as Job);
    else setSelectedSkiptrakJob(entry.job);
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="driver-header p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="driver-w1">W1</span>
            <div>
              <p className="text-xl font-bold leading-tight">{format(viewDate, "EEE d MMM")}</p>
              <p className="text-base text-muted-foreground">{driver.driver_name}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {driver.route_one_vehicles && (
              <div className="text-right">
                <p className="reg-plate text-foreground">{driver.route_one_vehicles.registration}</p>
                <p className="text-sm text-muted-foreground">{driver.route_one_vehicles.vehicle_type}</p>
              </div>
            )}
            <Button variant="ghost" size="icon" onClick={onLogout} className="h-12 w-12 text-muted-foreground" aria-label="Sign out">
              <LogOut className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl bg-muted p-1">
          <Button variant="ghost" size="icon" onClick={() => setViewDate((d) => addDays(d, -1))} className="h-12 w-12" aria-label="Previous day">
            <ChevronLeft className="h-6 w-6" />
          </Button>
          <button type="button" onClick={() => setViewDate(new Date())} className="min-h-12 flex-1 text-center">
            <span className="block text-base font-semibold">{format(viewDate, "EEEE d MMMM")}</span>
            {!viewingToday && <span className="block text-sm font-medium text-primary">Return to today</span>}
          </button>
          <Button variant="ghost" size="icon" onClick={() => setViewDate((d) => addDays(d, 1))} className="h-12 w-12" aria-label="Next day">
            <ChevronRight className="h-6 w-6" />
          </Button>
        </div>

        <div className="mt-4 flex items-end justify-between gap-3">
          <p className="text-xl font-bold">{totalJobs} job{totalJobs === 1 ? "" : "s"} · {stops.length} stop{stops.length === 1 ? "" : "s"}</p>
          <span className="rounded-full bg-primary-subtle px-3 py-1 text-sm font-semibold text-primary">{completedCount} done</span>
        </div>
      </div>

      <div className="space-y-3 p-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : totalJobs === 0 ? (
          <div className="space-y-3 py-20 text-center">
            <Truck className="mx-auto h-16 w-16 text-muted-foreground opacity-40" />
            <p className="text-xl font-semibold text-muted-foreground">No jobs assigned</p>
            <p className="text-base text-muted-foreground">Check back later for new assignments</p>
          </div>
        ) : (
          <>
            {nextStop && <DriverStopCard stop={nextStop} isNext onOpen={openEntry} />}
            {otherStops.map((stop) => <DriverStopCard key={stop.key} stop={stop} isNext={false} onOpen={openEntry} />)}
          </>
        )}
      </div>
      {nav}
    </div>
  );
};

/* ─── Me: existing contamination and skip tools in one field-mode tab ── */
const DriverMePage = ({ user, onLogout, nav }: { user: AppUser; onLogout: () => void; nav?: React.ReactNode }) => {
  const [section, setSection] = useState<"reports" | "skips" | "points">("reports");
  const reporter = { id: user.id, name: user.name, type: user.role };
  const sections = [
    { key: "reports" as const, label: "My reports", Icon: AlertTriangle },
    { key: "skips" as const, label: "Skips", Icon: Boxes },
    { key: "points" as const, label: "Leaderboard", Icon: Trophy },
  ];

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="driver-header p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="driver-w1">W1</span>
            <div>
              <h1 className="text-[28px] leading-9 font-bold">Me</h1>
              <p className="text-base text-muted-foreground">{user.name}</p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onLogout} className="h-12 w-12 text-muted-foreground" aria-label="Sign out">
            <LogOut className="h-5 w-5" />
          </Button>
        </div>
      </div>
      <div className="px-4 pt-4">
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted p-1" role="tablist" aria-label="Me sections">
          {sections.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg px-1 text-sm font-semibold",
                section === key ? "bg-background text-foreground shadow" : "text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      </div>
      {section === "reports" && <DriverContaminationsHub reporter={reporter} userName={user.name} embedded section="reports" />}
      {section === "skips" && <DriverSkipTracker reporter={reporter} userName={user.name} embedded />}
      {section === "points" && (
        <div className="space-y-6">
          <div>
            <h2 className="px-4 pt-1 text-lg font-semibold">Contamination points</h2>
            <DriverContaminationsHub reporter={reporter} userName={user.name} embedded section="points" />
          </div>
          <div>
            <h2 className="px-4 pt-1 text-lg font-semibold">Skip catalogue points</h2>
            <DriverSkipTracker reporter={reporter} userName={user.name} embedded section="points" />
          </div>
        </div>
      )}
      {nav}
    </div>
  );
};

/* ─── App Shell ── */
const AppShell = ({ user, onLogout }: { user: AppUser; onLogout: () => void }) => {
  const [view, setView] = useState<AppView>(user.role === "yard" ? "me" : "jobs");
  const nav = <BottomNav view={view} setView={setView} role={user.role} />;

  // Continuously share the driver's location with dispatch while logged in.
  useDriverLocationTracking(user.driver?.id, user.driver?.driver_name, user.role === "driver");

  if (view === "me") return <DriverMePage user={user} onLogout={onLogout} nav={nav} />;
  return <DriverDashboard driver={user.driver!} onLogout={onLogout} nav={nav} />;
};

/* ─── Main Page ───────────────────────────────── */
const DriverAppPage = () => {
  const [user, setUser] = useState<AppUser | null>(null);

  // Make this page install as the dedicated "WasteOne Driver" PWA
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const prevHref = link?.getAttribute("href") ?? null;
    const prevTitle = document.title;
    const prevAppleTitle = document
      .querySelector('meta[name="apple-mobile-web-app-title"]')
      ?.getAttribute("content") ?? null;

    if (link) link.setAttribute("href", "/manifest-driver.webmanifest");
    document.title = "WasteOne Driver";
    document
      .querySelector('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute("content", "WasteOne Driver");

    return () => {
      if (link && prevHref) link.setAttribute("href", prevHref);
      document.title = prevTitle;
      if (prevAppleTitle)
        document
          .querySelector('meta[name="apple-mobile-web-app-title"]')
          ?.setAttribute("content", prevAppleTitle);
    };
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("driver_session");
    if (!stored) return;
    try {
      const { id, ts, role, src } = JSON.parse(stored);
      if (Date.now() - ts >= 14 * 60 * 60 * 1000) {
        localStorage.removeItem("driver_session");
        return;
      }
      if (role === "yard") {
        driverAction("yard_restore", { id })
          .then(({ staff: data }) => {
            if (data) setUser({ id: data.id, name: data.staff_name, role: "yard" });
            else localStorage.removeItem("driver_session");
          })
          .catch(() => localStorage.removeItem("driver_session"));
      } else if (src === "profile") {
        supabase.functions
          .invoke("driver-auth", { body: { action: "restore", token: driverPass.get() } })
          .then(({ data }) => {
            const u = data?.user;
            if (data?.token) driverPass.set(data.token);
            if (u) {
              const profileDriver: Driver = {
                id: u.id,
                driver_name: u.name,
                driver_number: u.driver_number,
                pin: null,
                vehicle_id: null,
                route_one_vehicles: null,
              };
              setUser({ id: u.id, name: u.name, role: "driver", driver: profileDriver });
            } else {
              localStorage.removeItem("driver_session");
            }
          });
      } else {
        driverAction("driver_restore")
          .then(({ driver: data }) => {
            if (data)
              setUser({ id: data.id, name: data.driver_name, role: "driver", driver: data as Driver });
            else localStorage.removeItem("driver_session");
          })
          .catch(() => localStorage.removeItem("driver_session"));
      }
    } catch {
      localStorage.removeItem("driver_session");
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("driver_session");
    driverPass.clear();
    setUser(null);
  };

  return (
    <div className="brand-v2 driver-app">
      {user ? <AppShell user={user} onLogout={handleLogout} /> : <DriverLogin onLogin={setUser} />}
    </div>
  );
};

export default DriverAppPage;
