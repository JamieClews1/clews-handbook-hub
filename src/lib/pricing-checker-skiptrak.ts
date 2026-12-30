// Pricing Checker: Skiptrak jobs checked against the portal price list (rate cards).
// Read-only. The base price compared is the job's Haulage Cost (the lift / haulage price);
// added costs and weight charges are extras and never count towards the difference.
import { computeCardWindows, FLAT_ZONE, TONNAGE_SECTION, type RateCard } from '@/components/pricing/useRateCard';
import { MATRIX_ZONE_TO_CODE, matchMatrixPostcode, parsePostcodeParts, type MatrixPostcode } from './matrix-postcode-zone';
import { decimal, key, pennies, type AuditResult, type ExtraRule } from './pricing-checker';
import { calculateSurcharge, classifyVehicle, findRate, isEligibleMovement, type FuelSurchargeRate, type PostcodeZoneRow, type RawJob, type SurchargeZone } from './fuel-surcharge';

// The automatic Skiptrak audit starts here; earlier jobs stay out of this view.
export const SKIPTRAK_FROM = '2026-12-01';

export type SkiptrakJob = {
  job_number: string; job_date: string | null; customer: string | null; site: string | null; postcode: string | null;
  container_type: string | null; movement_type: string | null; waste_description: string | null; ewc: string | null;
  category: string | null; dom_comm: string | null; haulage: string | null; added: string | null; total: string | null;
  invoice_number: string | null;
};
export type PriceListCard = Pick<RateCard, 'id' | 'customer_type' | 'name' | 'customer_id' | 'vat_inclusive' | 'effective_date' | 'is_active'> & { customer_names: string[] };
export type PriceList = {
  cards: PriceListCard[];
  zones: { id: string; card_id: string; zone_code: string }[];
  rows: { id: string; card_id: string; section: string | null; label: string; unit: string | null; display_order: number }[];
  values: { row_id: string; zone_id: string; status: string; price: string | null }[];
  postcodes: MatrixPostcode[];
  fuel_rates?: { effective_from_date: string; vehicle_category: string; zone: string; surcharge_amount: string; customer_match: string | null }[];
  fuel_zones?: { zone_name: string; postcodes: string[] }[];
};
export type SkiptrakResult = AuditResult & { site: string; service: string; invoice: string };

/** A recurring skip is the same customer, site and container wording seen more than three times. */
export const RECURRING_SKIP_THRESHOLD = 3;
export function recurringSkipKey(j: Pick<SkiptrakJob, 'customer' | 'site' | 'container_type'>): string | null {
  const site = key(j.site ?? ''), container = key(j.container_type ?? '');
  if (!site || !container) return null;
  return JSON.stringify([key(j.customer ?? ''), site, container]);
}
export function splitRecurringSkips(jobs: SkiptrakJob[]): { included: SkiptrakJob[]; ignored: SkiptrakJob[] } {
  const counts = new Map<string, number>();
  for (const j of jobs) {
    const k = recurringSkipKey(j);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const included: SkiptrakJob[] = [], ignored: SkiptrakJob[] = [];
  for (const j of jobs) {
    const k = recurringSkipKey(j);
    if (k && (counts.get(k) || 0) > RECURRING_SKIP_THRESHOLD) ignored.push(j);
    else included.push(j);
  }
  return { included, ignored };
}

type Kind = 'skip' | 'roro' | 'artic' | null;
type Group = 'general' | 'plasterboard' | 'wood' | 'green' | 'hardcore' | 'soil' | 'inert' | 'card' | 'plastic' | 'metal';

/** Waste group from the job's EWC code only — never from free wording. */
const EWC_GROUPS: Record<string, Group> = {
  '200301': 'general', '170904': 'general', '170802': 'plasterboard',
  '170201': 'wood', '150103': 'wood', '200138': 'wood', '191207': 'wood', '200201': 'green',
  '170101': 'hardcore', '170102': 'hardcore', '170103': 'hardcore', '170107': 'hardcore', '170504': 'soil', '200202': 'inert',
  '150101': 'card', '200101': 'card', '170203': 'plastic', '150102': 'plastic', '200139': 'plastic',
  '170407': 'metal', '200140': 'metal', '160117': 'metal', '191203': 'metal',
};
export const wasteGroup = (ewc: string | null | undefined): Group | null => EWC_GROUPS[String(ewc ?? '').replace(/[^0-9]/g, '')] ?? null;

export function parseContainer(text: string | null | undefined) {
  const s = String(text ?? '');
  const m = s.match(/(\d+)\s*(?:yd|yard)/i);
  const size = m ? Number(m[1]) : null;
  const kind: Kind = /ro\s*-?\s*ro|roll on/i.test(s) ? 'roro' : size !== null && size <= 16 ? 'skip' : null;
  return { kind, size, enclosed: /\benc(?:losed)?\b/i.test(s), compactor: /compactor/i.test(s) };
}

function sizesIn(text: string): number[] | null {
  const out: number[] = [];
  for (const m of text.matchAll(/(\d+(?:\s*[\/-]\s*\d+)*)\s*(?:cu(?:bic)?\.?\s*)?(?:yd|yard)/gi)) {
    const nums = m[1].split(/[\/-]/).map((n) => Number(n.trim()));
    if (m[1].includes('-') && nums.length === 2) for (let n = nums[0]; n <= nums[1]; n++) out.push(n);
    else out.push(...nums);
  }
  return out.length ? out : null;
}
function groupsIn(text: string): Group[] {
  const g = new Set<Group>();
  if (/general waste|construction|c\s*&\s*d|municipal/i.test(text)) g.add('general');
  if (/plasterboard/i.test(text)) g.add('plasterboard');
  if (/wood/i.test(text)) g.add('wood');
  if (/green/i.test(text)) g.add('green');
  if (/inert/i.test(text)) { g.add('hardcore'); g.add('soil'); g.add('inert'); }
  if (/hardcore|concrete|brick/i.test(text)) g.add('hardcore');
  if (/soil/i.test(text)) g.add('soil');
  if (/card|paper/i.test(text)) g.add('card');
  if (/plastic/i.test(text)) g.add('plastic');
  if (/metal|alumini/i.test(text)) g.add('metal');
  return [...g];
}
const postcodeKey = (s: string | null | undefined) => { const p = parsePostcodeParts(s); return p && p.sector && p.inward ? `${p.outward} ${p.sector}${p.inward}` : null; };

/** What a price-list row prices, read from its own wording. */
export function parseRateRow(section: string | null, label: string, unit: string | null) {
  const sec = section ?? '', all = `${sec} ${label}`;
  const sizes = sizesIn(label) ?? sizesIn(sec);
  const labelGroups = groupsIn(label);
  const kind: Kind = /artic/i.test(all) ? 'artic' : /ro\s*-?\s*ro/i.test(all) ? 'roro' : /skip/i.test(all) ? 'skip'
    : sizes && sizes.every((n) => n >= 20) ? 'roro' : sizes && sizes.every((n) => n <= 16) ? 'skip' : null;
  const pc = all.toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/);
  return {
    lift: sec !== TONNAGE_SECTION && (!unit || /^per (lift|load|exchange)$/i.test(unit.trim())),
    wasted: /wasted journey/i.test(label),
    kind, sizes,
    groups: labelGroups.length ? labelGroups : groupsIn(sec),
    enclosure: /same for enclosed/i.test(all) ? 'any' : /enclosed/i.test(all) ? 'enclosed' : /\bopen\b/i.test(all) ? 'open' : 'any',
    compactor: /compactor/i.test(all),
    postcode: pc ? postcodeKey(pc[0]) : null,
  };
}

/** VAT-inclusive list price as exact ex-VAT pennies (÷ 1.2, half-up). */
export function listPennies(price: string, vatInclusive: boolean): number | null {
  const v = decimal(price); if (!v || v.n < 0n) return null;
  const n = vatInclusive ? v.n * 1000n : v.n * 100n, d = vatInclusive ? v.d * 12n : v.d;
  const p = Number((n + d / 2n) / d); return Number.isSafeInteger(p) ? p : null;
}

const BROKER_GROUPS: { customer: RegExp; card: RegExp }[] = [
  { customer: /papilo|allwood|project waste|kenny/i, card: /papilo/i },
  { customer: /reconomy|biffa|go green|suez|select a skip/i, card: /reconomy/i },
];
const gbp = (p: number) => `£${(p / 100).toFixed(2)}`;
/** Customers whose agreed rates carry no fuel surcharge, so none is expected on their jobs. */
export const NO_FUEL_SURCHARGE = /reconomy/i;

/** The portal's own fuel surcharge rules, applied to one Skiptrak job. */
const fuelRate = (r: NonNullable<PriceList['fuel_rates']>[number]): FuelSurchargeRate => ({
  id: `${r.vehicle_category}|${r.zone}|${r.customer_match ?? ''}|${r.effective_from_date}`,
  effective_from_date: r.effective_from_date,
  vehicle_category: r.vehicle_category as FuelSurchargeRate['vehicle_category'],
  zone: r.zone as FuelSurchargeRate['zone'],
  surcharge_amount: Number(r.surcharge_amount),
  active: true,
  customer_match: r.customer_match,
});

const fuelJob = (j: SkiptrakJob): RawJob => ({
  id: j.job_number, job_number: j.job_number, source: 'skiptrak', job_date: j.job_date,
  customer: j.customer, site: j.site, movement_type: j.movement_type, job_type: null,
  container_type: j.container_type, vehicle_registration: null,
  raw: { Category: j.category, 'Location Postc': j.postcode },
});

/** Expected fuel surcharge in exact pennies, with the vehicle and zone it was worked out from. */
export function expectedFuelSurcharge(j: SkiptrakJob, rates: FuelSurchargeRate[], zones: PostcodeZoneRow[], zoneOverride?: SurchargeZone): { amount: number; detail: string } {
  const raw = fuelJob(j), calc = calculateSurcharge(raw, rates, zones);
  // When the lift price is accepted from another matrix zone, use that zone's fuel rate too.
  // This keeps a correctly charged Zone 2 job from being rejected just because its postcode
  // is absent from the skip matrix or falls back to Zone 3 in the fuel-zone table.
  if (zoneOverride && j.job_date && isEligibleMovement(raw)) {
    const vehicle = calc.vehicle_category ?? classifyVehicle(raw);
    const rate = vehicle && findRate(rates, vehicle, zoneOverride, j.job_date, j.customer);
    if (rate) {
      const amount = pennies(Number(rate.surcharge_amount).toFixed(2));
      if (amount !== null) return { amount, detail: `${vehicle}${zoneOverride !== 'NA' ? ` · ${zoneOverride}` : ''}` };
    }
  }
  if (!calc.applied || calc.vehicle_category === null) return { amount: 0, detail: '' };
  const amount = pennies(calc.surcharge_amount.toFixed(2));
  if (amount === null) return { amount: 0, detail: '' };
  return { amount, detail: `${calc.vehicle_category}${calc.zone && calc.zone !== 'NA' ? ` · ${calc.zone}` : ''}` };
}

/** Job number -> how many Skiptrak jobs in all history share its customer, site, container and haulage price. */
export type RepeatPrices = Record<string, number>;
/** A price is taken as agreed once the same skip has been done at it more than three times. */
export const REPEAT_PRICE_THRESHOLD = 3;
export function splitRepeatedPrices(jobs: SkiptrakJob[], repeats: RepeatPrices = {}): { included: SkiptrakJob[]; ignored: SkiptrakJob[] } {
  const included: SkiptrakJob[] = [], ignored: SkiptrakJob[] = [];
  for (const j of jobs) (Number(repeats[j.job_number] || 0) > REPEAT_PRICE_THRESHOLD ? ignored : included).push(j);
  return { included, ignored };
}

/** A customer whose jobs must be checked against one chosen price list (e.g. a residential customer
* whose Skiptrak jobs are recorded as Commercial). */
export type PriceListOverride = { customer: string; card_id: string };
/** card_id marking a customer as bespoke: their pricing is not recorded in the portal, so their jobs are ignored. */
export const BESPOKE_PRICING = 'bespoke';
export function splitBespokeCustomers(jobs: SkiptrakJob[], overrides: PriceListOverride[] = []): { included: SkiptrakJob[]; ignored: SkiptrakJob[] } {
  const bespoke = new Set(overrides.filter((o) => o.card_id === BESPOKE_PRICING).map((o) => key(o.customer)).filter(Boolean));
  const included: SkiptrakJob[] = [], ignored: SkiptrakJob[] = [];
  for (const j of jobs) (bespoke.has(key(j.customer ?? '')) ? ignored : included).push(j);
  return { included, ignored };
}

/** Exclude recorded waste absent from every list; missing evidence remains Can't check. */
export function splitUnlistedWaste(jobs: SkiptrakJob[], list: PriceList): { included: SkiptrakJob[]; ignored: SkiptrakJob[] } {
  const groups = new Set(list.rows.flatMap(r => parseRateRow(r.section, r.label, r.unit).groups));
  const wording = list.rows.map(r => key(`${r.section ?? ''} ${r.label}`));
  const included: SkiptrakJob[] = [], ignored: SkiptrakJob[] = [];
  for (const j of jobs) {
    const group = wasteGroup(j.ewc), description = key(j.waste_description ?? '');
    const listed = group ? groups.has(group) : !!description && wording.some(w => ` ${w} `.includes(` ${description} `));
    const missing = !group && !description;
    (listed || missing ? included : ignored).push(j);
  }
  return { included, ignored };
}

export function checkSkiptrakPrices(jobs: SkiptrakJob[], list: PriceList, rules: ExtraRule[] = [], overrides: PriceListOverride[] = [], repeats: RepeatPrices = {}): SkiptrakResult[] {
  const { included } = splitUnlistedWaste(splitRepeatedPrices(splitRecurringSkips(splitBespokeCustomers(jobs, overrides).included).included, repeats).included, list);
  const forced = new Map(overrides.filter((o) => o.card_id !== BESPOKE_PRICING).map((o): [string, string] => [key(o.customer), o.card_id]).filter(([k]) => k));
  const fuelRates = (list.fuel_rates || []).map(fuelRate);
  const fuelZones = (list.fuel_zones || []) as PostcodeZoneRow[];
  // Each broker group keeps its own run of yearly cards; the shared window helper would otherwise
  // treat two different brokers' cards starting the same day as one replacing the other.
  const windows = computeCardWindows(list.cards.filter((c) => c.is_active).map((c) => c.customer_type === 'broker'
    ? { ...c, customer_id: `broker-${BROKER_GROUPS.findIndex((g) => g.card.test(c.name))}-${BROKER_GROUPS.some((g) => g.card.test(c.name)) ? '' : c.id}` } : c) as unknown as RateCard[], '9999-12-31');
  const validOn = (c: PriceListCard, date: string) => { const w = windows.get(c.id); return !!w && (!w.start || w.start <= date) && (!w.end || date <= w.end); };
  const rowsByCard = new Map<string, (PriceList['rows'][number] & ReturnType<typeof parseRateRow>)[]>();
  for (const r of list.rows) rowsByCard.set(r.card_id, [...(rowsByCard.get(r.card_id) || []), { ...r, ...parseRateRow(r.section, r.label, r.unit) }]);
  const zoneId = new Map(list.zones.map((z) => [`${z.card_id}|${z.zone_code}`, z.id]));
  const valueAt = new Map(list.values.map((v) => [`${v.row_id}|${v.zone_id}`, v]));
  const zoneCache = new Map<string, ReturnType<typeof matchMatrixPostcode>>();
  const zoneOf = (pc: string) => { let z = zoneCache.get(pc); if (!z) { z = matchMatrixPostcode(pc, list.postcodes); zoneCache.set(pc, z); } return z; };

  const dupKey = (j: SkiptrakJob, c: number) => JSON.stringify([key(j.customer ?? ''), j.job_date, key(j.site ?? ''), key(j.container_type ?? ''), key(j.movement_type ?? ''), key(j.waste_description ?? ''), c]);
  const duplicates = new Map<string, number>();
  for (const j of included) { const c = pennies(j.haulage ?? ''); if (c !== null && c > 0) duplicates.set(dupKey(j, c), (duplicates.get(dupKey(j, c)) || 0) + 1); }

  type Found = { correct: number; note: string } | { cant: string } | null;
  /** Unique priced row on one card for this job; null when the card has no row for it. */
  const priceOn = (card: PriceListCard, j: SkiptrakJob, wasted: boolean): Found => {
    const c = parseContainer(j.container_type), group = wasteGroup(j.ewc), jobPc = postcodeKey(j.postcode);
    const cands = (rowsByCard.get(card.id) || []).filter((r) => r.lift && r.wasted === wasted && r.kind !== 'artic'
      && (!r.kind || r.kind === c.kind) && (wasted || !r.sizes || (c.size !== null && r.sizes.includes(c.size)))
      && (wasted || r.enclosure === 'any' || (r.enclosure === 'enclosed') === c.enclosed)
      && (!r.compactor || c.compactor) && (!r.postcode || r.postcode === jobPc)
      && (card.customer_type === 'bespoke' || !!r.kind));
    const specific = wasted ? cands : cands.filter((r) => group && r.groups.includes(group));
    const generic = cands.filter((r) => !r.groups.length && (card.customer_type === 'bespoke' || r.kind === 'roro'));
    const chosen = specific.length ? specific : generic;
    if (!chosen.length) return null;
    if (chosen.length > 1) return { cant: `More than one price on ${card.name} matches this job (${chosen.map((r) => r.label).join('; ')}). Resolve the price-list overlap.` };
    const row = chosen[0], flat = zoneId.get(`${card.id}|${FLAT_ZONE}`);
    const hasMatrix = list.zones.some((z) => z.card_id === card.id && z.zone_code !== FLAT_ZONE);
    let zoneLabel = '', value = flat ? valueAt.get(`${row.id}|${flat}`) : undefined;
    if (hasMatrix && !value) {
      const baseZone = zoneOf(j.postcode ?? '');
      const pc = parsePostcodeParts(j.postcode);
      const z = baseZone.status === 'ambiguous' && pc?.outward === 'NN6' && pc.sector === '7'
        ? { ...baseZone, status: 'matched' as const, zone: /\b(?:crick|dirft)\b/i.test(j.site ?? '') ? 'Zone 1' : 'Zone 3' }
        : baseZone;
      if (z.status === 'none') return { cant: `Postcode ${j.postcode || '(blank)'} is not on the pricing matrix, so no zone price applies.` };
      if (z.status === 'ambiguous') return { cant: `Postcode ${j.postcode} sits in a sector the pricing matrix splits between zones (${[...new Set(z.matches.map((m) => m.zone_code))].join(' / ')}).` };
      zoneLabel = z.zone;
      const id = zoneId.get(`${card.id}|${MATRIX_ZONE_TO_CODE[z.zone] ?? ''}`);
      value = id ? valueAt.get(`${row.id}|${id}`) : undefined;
    }
    const where = `${card.name} · ${[row.section, row.label].filter(Boolean).join(' · ')}${zoneLabel ? ` · ${zoneLabel}` : ''}`;
    if (!value || value.status !== 'price' || value.price == null) return { cant: `${where} has no fixed price (${!value ? 'no price entered' : value.status === 'call_for_quote' ? 'call for quote' : 'wording only'}).` };
    const correct = listPennies(value.price, card.vat_inclusive);
    if (correct === null) return { cant: `${where} has a price that cannot be read.` };
    return { correct, note: `${where}: ${gbp(correct)}${card.vat_inclusive ? ` ex VAT (list price £${value.price} includes VAT)` : ''}.` };
  };

  type MatrixMatch = { correct: number; note: string; fuelZone?: SurchargeZone };
  /** An exact lift price on any relevant active matrix row is accepted, even when it is not the
   * customer's usual card or the postcode's usual zone. Fuel is still checked separately below. */
  const priceAnywhere = (cards: PriceListCard[], j: SkiptrakJob, wasted: boolean, charged: number): MatrixMatch | null => {
    const c = parseContainer(j.container_type), group = wasteGroup(j.ewc), jobPc = postcodeKey(j.postcode);
    for (const card of cards) {
      const cands = (rowsByCard.get(card.id) || []).filter((r) => r.lift && r.wasted === wasted && r.kind !== 'artic'
        && (!r.kind || r.kind === c.kind) && (wasted || !r.sizes || (c.size !== null && r.sizes.includes(c.size)))
        && (wasted || r.enclosure === 'any' || (r.enclosure === 'enclosed') === c.enclosed)
        && (!r.compactor || c.compactor) && (!r.postcode || r.postcode === jobPc)
        && (card.customer_type === 'bespoke' || !!r.kind));
      const specific = wasted ? cands : cands.filter((r) => group && r.groups.includes(group));
      const generic = cands.filter((r) => !r.groups.length && (card.customer_type === 'bespoke' || r.kind === 'roro'));
      const chosen = specific.length ? specific : generic;
      for (const row of chosen) {
        const flat = zoneId.get(`${card.id}|${FLAT_ZONE}`);
        const flatValue = flat ? valueAt.get(`${row.id}|${flat}`) : undefined;
        const hasMatrix = list.zones.some((z) => z.card_id === card.id && z.zone_code !== FLAT_ZONE);
        const options: { zoneLabel: string; value: PriceList['values'][number] | undefined }[] = flatValue
          ? [{ zoneLabel: '', value: flatValue }]
          : hasMatrix
            ? list.zones.filter((z) => z.card_id === card.id && z.zone_code !== FLAT_ZONE).map((z) => ({ zoneLabel: z.zone_code, value: valueAt.get(`${row.id}|${z.id}`) }))
            : flat ? [{ zoneLabel: '', value: flatValue }] : [];
        for (const option of options) {
          const value = option.value;
          if (!value || value.status !== 'price' || value.price == null) continue;
          const correct = listPennies(value.price, card.vat_inclusive);
          if (correct !== charged) continue;
          const where = `${card.name} · ${[row.section, row.label].filter(Boolean).join(' · ')}${option.zoneLabel ? ` · ${option.zoneLabel}` : ''}`;
          const fuelZone = ({ Z1: 'Zone 1', Z2: 'Zone 2', Z3: 'Zone 3', Z3R: 'Zone 3', Z4R: 'Zone 3', Z4: 'Zone 3' } as Record<string, SurchargeZone>)[option.zoneLabel];
          return { correct, note: where, fuelZone };
        }
      }
    }
    return null;
  };

  return included.map((j, i) => {
    // A blank haulage cost counts as no haulage (same rule as the customer portal cost split).
    const date = j.job_date ?? '', charged = String(j.haulage ?? '').trim() === '' ? 0 : pennies(j.haulage ?? ''), types: string[] = [], reasons: string[] = [];
    const mv = key(j.movement_type ?? ''), c = parseContainer(j.container_type), name = key(j.customer ?? '');
    let correct: number | null = null, cant = '', matrixNote = '', matrixFuelZone: SurchargeZone | undefined;
    const collect = mv === 'collect', wasted = mv === 'wasted';
    if (collect) { correct = 0; reasons.push('Collections carry no haulage charge.'); }
    else if (!['deliver', 'exchange', 'tip/return', 'wasted'].includes(mv)) cant = `The price list has no price for the movement type "${j.movement_type || 'blank'}".`;
    else if (!c.kind) cant = `The price list has no skip or RoRo price for the container "${j.container_type || 'blank'}".`;
    else {
      const valid = list.cards.filter((card) => card.is_active && validOn(card, date));
      const forcedCard = forced.get(name);
      let found: Found = null;
      if (forcedCard) {
        const card = valid.find((c) => c.id === forcedCard);
        found = !card ? { cant: `The price list chosen for ${j.customer || 'this customer'} is not active on the job date, so this job cannot be checked.` }
          : priceOn(card, j, wasted) ?? { cant: `${card.name} has no price for a ${j.container_type} with ${j.waste_description || 'this waste'} (EWC ${j.ewc || 'blank'}).` };
      } else {
        for (const card of valid.filter((card) => card.customer_type === 'bespoke' && card.customer_names.some((n) => key(n) === name))) {
          const f = priceOn(card, j, wasted);
          if (f && found) { found = { cant: 'More than one customer price list matches this job.' }; break; }
          found = f ?? found;
        }
        if (!found) {
          const broker = BROKER_GROUPS.find((b) => b.customer.test(j.customer ?? ''));
          const from = (match: (card: PriceListCard) => boolean): Exclude<Found, null> => {
            const cards = valid.filter(match);
            if (cards.length !== 1) return { cant: cards.length ? 'More than one standard price list covers this job date.' : 'No price list in the portal covers this customer type on the job date.' };
            return priceOn(cards[0], j, wasted) ?? { cant: `${cards[0].name} has no price for a ${j.container_type} with ${j.waste_description || 'this waste'} (EWC ${j.ewc || 'blank'}).` };
          };
          // A broker is priced on its broker list even when Skiptrak marks the job Domestic.
          if (broker) found = from((card) => card.customer_type === 'broker' && broker.card.test(card.name));
          else {
            const trade = from((card) => card.customer_type === 'trade');
            if (key(j.dom_comm ?? '') !== 'domestic') found = trade;
            else {
              // Skiptrak's Domestic mark is not reliable: most of those skips are on Trade rates. The
              // Residential list is used only when the lift price charged is exactly its price.
              const res = from((card) => card.customer_type === 'residential');
              found = 'correct' in res && res.correct === charged && !('correct' in trade && trade.correct === charged) ? res
                : 'correct' in trade ? trade : res;
            }
          }
        }
      }
      if ('cant' in found) cant = found.cant; else { correct = found.correct; reasons.push(found.note); }
      // A price that is visibly present on another relevant matrix row is not a pricing error.
      // Keep the fuel calculation independent, so this does not excuse a missing fuel surcharge.
      if (charged !== null && charged > 0) {
        const match = priceAnywhere(valid, j, wasted, charged);
        if (match && (cant || correct !== charged)) {
          correct = charged;
          cant = '';
          matrixFuelZone = match.fuelZone;
          matrixNote = `Charged lift price ${gbp(charged)} also appears on ${match.note}; treated as correct because it is shown on the pricing matrix.`;
        }
      }
    }
    if (cant) { types.push("Can't check"); reasons.push(cant); }
    if (matrixNote) reasons.push(matrixNote);
    if (charged === null || charged < 0 || (charged === 0 && !collect)) { types.push('Invalid price'); reasons.push(charged === null ? 'Haulage charged cannot be read.' : charged === 0 ? 'Haulage charged is £0 or blank.' : 'Haulage charged is negative.'); }
    // The fuel surcharge is part of the price checked: the expected side carries the surcharge the
    // portal's own rules give this job, and the charged side carries it back only when the job's
    // recorded added cost is exactly that surcharge. Other extras stay out.
    const noFuel = NO_FUEL_SURCHARGE.test(j.customer ?? '');
    const fuel = noFuel ? { amount: 0, detail: '' } : expectedFuelSurcharge(j, fuelRates, fuelZones, matrixFuelZone);
    if (noFuel && !collect) reasons.push('Reconomy jobs carry no fuel surcharge, so none is added to the price list.');
    const chargedFuel = fuel.amount > 0 && pennies(j.added ?? '') === fuel.amount ? fuel.amount : 0;
    const chargedTotal = charged === null ? null : charged + chargedFuel;
    const correctTotal = correct === null ? null : correct + fuel.amount;
    if (fuel.amount > 0) reasons.push(`Fuel surcharge ${gbp(fuel.amount)} (${fuel.detail}) ${chargedFuel ? 'is charged on this job' : 'is not charged on this job'}.`);
    const difference = chargedTotal !== null && correctTotal !== null ? chargedTotal - correctTotal : null;
    if (difference !== null && difference !== 0) { types.push('Wrong price'); reasons.push(`Charged ${gbp(chargedTotal!)} differs from the price list. Weight charges and other extras are excluded.`); }
    if (charged !== null && charged > 0 && (duplicates.get(dupKey(j, charged)) || 0) > 1) { types.push('Possible duplicate'); reasons.push('Another job has the same customer, site, date, container, movement, waste and haulage charge.'); }
    const f: Record<string, string> = { customer: j.customer ?? '', service: j.movement_type ?? '', skip: j.container_type ?? '', waste: j.waste_description ?? '' };
    const expected = rules.filter((r) => (['customer', 'service', 'skip', 'waste'] as const).every((k) => !key(r[k]) || key(r[k]) === key(f[k])));
    const extra = pennies(j.added ?? ''), extraTotal = expected.reduce((s, r) => s + (pennies(r.amount) || 0), 0);
    if (expected.length && (extra === null || extra < extraTotal)) { types.push('Missing extra'); reasons.push(`Expected extras (${expected.map((r) => r.name).join(', ')}) total ${gbp(extraTotal)}; recorded added cost is ${extra === null ? 'not recorded' : gbp(extra)}. This does not change the haulage difference.`); }
    return {
      row: i, job: j.job_number, date, customer: j.customer ?? '', types, charged: chargedTotal, correct: correctTotal, difference,
      reason: reasons.join(' '), canCheck: correct !== null && charged !== null,
      site: [j.site, j.postcode].filter(Boolean).join(' · '), service: [j.container_type, j.movement_type, j.waste_description].filter(Boolean).join(' · '), invoice: j.invoice_number ?? '',
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || b.job.localeCompare(a.job, undefined, { numeric: true }));
}
