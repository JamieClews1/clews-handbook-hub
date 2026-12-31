import type { PlForecastMonth } from "./company-pl-analysis";
export type TradingMonth = { source: string; yr: number; mo: number; jobs: number; tonnes: number; value: number; unpriced: number };
export type TradingEvidence = { cutoff: string | null; months: TradingMonth[]; customers: { source: string; customer: string; current_value: number; previous_value: number; current_tonnes: number; previous_tonnes: number }[] };

/** Relative operational momentum, not accounting income. Matched reporting days are supplied by the RPC. */
export function tradingFactor(data: TradingEvidence | null, year: number, reportedMonths: number, forecastMonth: number): number | null {
  if (!data?.cutoff) return null;
  const lastMonth = Number(data.cutoff.slice(5, 7));
  if (lastMonth <= reportedMonths) return null;
  const recentStart = Math.max(reportedMonths + 1, lastMonth - 1);
  const start = forecastMonth <= lastMonth ? forecastMonth : recentStart;
  const end = forecastMonth <= lastMonth ? forecastMonth : lastMonth;
  const sum = (yr: number, from: number, to: number) => data.months.filter((m) => m.yr === yr && m.mo >= from && m.mo <= to).reduce((s, m) => s + Number(m.value), 0);
  const basePrev = sum(year - 1, 1, reportedMonths), baseCur = sum(year, 1, reportedMonths);
  const recentPrev = sum(year - 1, start, end), recentCur = sum(year, start, end);
  if (basePrev <= 0 || baseCur <= 0 || recentPrev <= 0 || recentCur <= 0) return null;
  for (const source of ["skiptrak", "midweigh"]) {
    // A missing baseline month is unknown, not zero: it would artificially inflate recent growth.
    if (![year, year - 1].every((yr) => Array.from({ length: reportedMonths }, (_, i) => i + 1).every((mo) => data.months.some((m) => m.source === source && m.yr === yr && m.mo === mo)))) return null;
    if (![year, year - 1].every((yr) => data.months.some((m) => m.source === source && m.yr === yr && m.mo >= start && m.mo <= end))) return null;
  }
  return (recentCur / recentPrev) / (baseCur / basePrev);
}

export function adjustTradingForecast(rows: PlForecastMonth[], data: TradingEvidence | null, year: number, reportedMonths: number): PlForecastMonth[] {
  return rows.map((m, i) => {
    const factor = tradingFactor(data, year, reportedMonths, reportedMonths + i + 1);
    if (factor === null) return m;
    const sales = m.sales * factor, grossProfit = m.grossProfit * factor;
    return { ...m, sales, grossProfit, netProfit: m.netProfit + grossProfit - m.grossProfit };
  });
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Unreported months whose forecast is scaled by portal Skiptrak and Midweigh sales.
 * `recorded` months have their own portal sales; later months follow the latest recorded trend.
 */
export function tradingCoverage(data: TradingEvidence | null, year: number, reportedMonths: number) {
  if (!data?.cutoff) return [];
  const lastMonth = Number(data.cutoff.slice(5, 7)), lastDay = Number(data.cutoff.slice(8, 10));
  const sum = (yr: number, mo: number) => data.months.filter((m) => m.yr === yr && m.mo === mo).reduce((s, m) => s + Number(m.value), 0);
  return Array.from({ length: Math.max(0, 12 - reportedMonths) }, (_, i) => reportedMonths + i + 1).flatMap((month) => {
    const factor = tradingFactor(data, year, reportedMonths, month);
    if (factor === null) return [];
    const recorded = month <= lastMonth;
    const complete = recorded && (month < lastMonth || lastDay >= new Date(Date.UTC(year, month, 0)).getUTCDate());
    return [{ month, name: MONTH_NAMES[month - 1], factor, recorded, complete, value: recorded ? sum(year, month) : null, previousValue: recorded ? sum(year - 1, month) : null }];
  });
}

/** Plain-English note naming the months that use recorded portal sales; empty when none do. */
export function tradingCoverageNote(data: TradingEvidence | null, year: number, reportedMonths: number): string {
  const recorded = tradingCoverage(data, year, reportedMonths).filter((m) => m.recorded);
  if (!recorded.length || !data?.cutoff) return "";
  const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
  const [y, mo, d] = data.cutoff.split("-").map(Number);
  const through = `${d} ${MONTH_NAMES[mo - 1]} ${y}`;
  return recorded.map((m) => `${m.name}'s forecast uses the Skiptrak and Midweigh sales recorded in the portal ${m.complete ? "for the whole month" : `up to ${through}`}: ${gbp(m.value ?? 0)} against ${gbp(m.previousValue ?? 0)} for the same days last year.`).join(" ");
}

export const PL_TRADING_STORAGE_KEY = "company-pl-trading-scenario";
/** Portal sales shape the forecast unless someone has switched the scenario off on this device. */
export function readTradingPreference(stored: string | null | undefined): boolean {
  return stored !== "false";
}
