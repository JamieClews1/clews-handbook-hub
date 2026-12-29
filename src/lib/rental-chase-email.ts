import { binWasteTypeLabel, type OverRentalBin } from "./overRental";

export { binWasteTypeLabel };
export type { OverRentalBin };

// Default chase email wording. {wasteType} names what the container holds so the
// customer knows which load is being discussed; it falls back to the EWC code, or
// states plainly when nothing was recorded. {chargesFrom} is the date the rental
// charges start — the date set in Rental Settings, or the coming Wednesday.
export const DEFAULT_CHASE_EMAIL_TEMPLATE =
  `Dear {customer},\n\n` +
  `Our records show a {containerType} container holding {wasteType} has been on site at {site} for {days} days, which is beyond the {freeDays}-day free rental period.\n\n` +
  `Rental charges of {rate} apply for this container from {chargesFrom}. Please arrange a collection or exchange, or contact us to confirm how you would like to proceed.\n\n` +
  `If you would like the container to remain on site, please reply to confirm acceptance of the rental charges.\n\n` +
  `Kind regards,\nClews Recycling`;

// Weekly rental cost label for a bin, based on its category and the configured rates.
export function rentalRateLabel(bin: OverRentalBin, skipRate: number, roroRate: number): string {
  const rate = bin.category === "roro" ? roroRate : skipRate;
  return `£${rate.toFixed(2)} + VAT per week`;
}

// Site name followed by its postcode, e.g. "Solutions Ltd, NN11 7HJ".
export function siteWithPostcode(bin: OverRentalBin): string {
  const pc = (bin.postcode ?? "").trim().toUpperCase();
  if (!pc || bin.site.toUpperCase().replace(/\s/g, "").includes(pc.replace(/\s/g, ""))) return bin.site;
  return `${bin.site}, ${pc}`;
}

// The coming Wednesday, counting today when today is already Wednesday.
// Built in UTC so the calendar day never shifts at a timezone boundary.
export function nextWednesday(today: Date = new Date()): Date {
  const delta = (3 - today.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + delta));
}

// "Wednesday 30 December 2026"
export function formatChargesFrom(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`;
}

// The date rental charges start: the coming Wednesday, worked out fresh for each email.
export function chargesFromLabel(today: Date = new Date()): string {
  return formatChargesFrom(nextWednesday(today));
}

// Fill the chase email template placeholders with this bin's details.
export function renderChaseTemplate(
  template: string,
  bin: OverRentalBin,
  freeDays: number,
  rateLabel: string,
  chargesFrom: string,
): string {
  return (template || DEFAULT_CHASE_EMAIL_TEMPLATE)
    .split("{customer}").join(bin.customer)
    .split("{site}").join(siteWithPostcode(bin))
    .split("{containerType}").join(bin.containerType)
    .split("{wasteType}").join(binWasteTypeLabel(bin))
    .split("{days}").join(String(bin.daysSinceActivity ?? ""))
    .split("{freeDays}").join(String(freeDays))
    .split("{rate}").join(rateLabel)
    .split("{chargesFrom}").join(chargesFrom);
}
