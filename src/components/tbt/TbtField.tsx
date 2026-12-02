import * as React from "react";
import { cn } from "@/lib/utils";

const control = "min-h-11 w-full rounded-lg border border-tbt-line bg-tbt-surface px-3 text-[15px] text-tbt-ink disabled:opacity-60";

export function TbtField({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("block min-w-0 space-y-1", className)}>
      <span className="block text-[14px] font-medium text-tbt-mute">{label}</span>
      {children}
    </label>
  );
}

interface TbtSelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> {
  label: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  wrapperClassName?: string;
}
/** Labelled drop-down with a 44px tap target. */
export function TbtSelect({ label, options, onChange, wrapperClassName, className, ...props }: TbtSelectProps) {
  return (
    <TbtField label={label} className={wrapperClassName}>
      <select className={cn(control, className)} onChange={e => onChange(e.target.value)} {...props}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </TbtField>
  );
}

interface TbtInputProps extends React.InputHTMLAttributes<HTMLInputElement> { label: string; wrapperClassName?: string }
export const TbtInput = React.forwardRef<HTMLInputElement, TbtInputProps>(({ label, wrapperClassName, className, ...props }, ref) => (
  <TbtField label={label} className={wrapperClassName}>
    <input ref={ref} className={cn(control, className)} {...props} />
  </TbtField>
));
TbtInput.displayName = "TbtInput";

interface TbtTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> { label: string; wrapperClassName?: string }
export function TbtTextarea({ label, wrapperClassName, className, ...props }: TbtTextareaProps) {
  return (
    <TbtField label={label} className={wrapperClassName}>
      <textarea className={cn(control, "py-2 leading-6", className)} {...props} />
    </TbtField>
  );
}

export function TbtPageTitle({ title, note, children }: { title: string; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-3xl">
        <h2 className="font-tbt-heading text-[30px] font-bold leading-9 text-tbt-ink">{title}</h2>
        {note && <p className="mt-1 text-[15px] text-tbt-mute">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function TbtLoadState({ loading, error, retry, what }: { loading: boolean; error: boolean; retry: () => void; what: string }) {
  if (loading) return <p role="status" className="text-[15px] text-tbt-mute">Loading {what}…</p>;
  if (error)
    return (
      <div role="alert" className="rounded-[10px] border border-tbt-bad bg-tbt-bad-bg p-4 text-[15px] text-tbt-ink">
        {what.charAt(0).toUpperCase() + what.slice(1)} could not be loaded.{" "}
        <button type="button" className="min-h-11 font-semibold underline" onClick={retry}>Try again</button>
      </div>
    );
  return null;
}
