import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BESPOKE_PRICING, checkSkiptrakPrices, splitBespokeCustomers, listPennies, parseContainer, parseRateRow, SKIPTRAK_FROM, splitUnlistedWaste, splitRecurringSkips, splitRepeatedPrices, type PriceList, type SkiptrakJob } from './pricing-checker-skiptrak';

const card = (id: string, customer_type: any, name: string, extra: any = {}) => ({ id, customer_type, name, customer_id: null, vat_inclusive: false, effective_date: '2026-04-01', is_active: true, customer_names: [], ...extra });
const list: PriceList = {
  cards: [card('T', 'trade', 'Trade Rates 2026'), card('R', 'residential', 'Residential Skip Rates 2026', { vat_inclusive: true }),
    card('P', 'broker', 'Papilo / Allwood / Project Waste / Kenny — Trade Rates 2026'), card('M', 'broker', 'Reconomy (Major Broker) Rates 2026'), card('B', 'bespoke', 'Blind Co — Bespoke', { customer_names: ['The Blind Company Ltd'] })],
  zones: [['T', 'Z1'], ['T', 'Z2'], ['T', 'Z3'], ['T', 'Z3R'], ['T', 'FLAT'], ['R', 'Z1'], ['P', 'Z1'], ['M', 'Z1'], ['B', 'FLAT']].map(([card_id, zone_code]) => ({ id: `${card_id}-${zone_code}`, card_id, zone_code })),
  rows: [
    { id: 't12', card_id: 'T', section: 'Skip Hire — General Waste (20 03 01) / Construction & Demolition (17 09 04)', label: '12 YD open', unit: null, display_order: 1 },
    { id: 't12e', card_id: 'T', section: 'Skip Hire — General Waste (20 03 01) / Construction & Demolition (17 09 04)', label: '12 YD enclosed', unit: null, display_order: 2 },
    { id: 'tw', card_id: 'T', section: 'Skip Hire', label: 'Haulage / Wasted Journey', unit: null, display_order: 0 },
    { id: 'trh', card_id: 'T', section: 'RoRo — Haulage', label: '20 - 40 YD RoRo Haulage', unit: null, display_order: 3 },
    { id: 'trg', card_id: 'T', section: 'RoRo — General Waste / Construction & Demolition', label: '20 - 40 YD RoRo Inc 2 / Inc 3', unit: null, display_order: 4 },
    { id: 'tss', card_id: 'T', section: 'RoRo — Inert (0% contamination)', label: '20YD Soil & Stone (14T inc)', unit: null, display_order: 5 },
    { id: 'tt', card_id: 'T', section: 'Tonnage & Material Rates', label: 'General Waste', unit: 'per tonne', display_order: 6 },
    { id: 'r8', card_id: 'R', section: 'Skip Hire (inc VAT)', label: '8 cubic yard — General Waste / Construction & Demolition', unit: null, display_order: 1 },
    { id: 'p12', card_id: 'P', section: 'Skip Hire — General Waste (20 03 01) / Construction & Demolition (17 09 04)', label: '12 YD open', unit: null, display_order: 1 },
    { id: 'm12', card_id: 'M', section: 'Skip Hire — General Waste (20 03 01) / Construction & Demolition (17 09 04)', label: '12 YD open', unit: null, display_order: 1 },
    { id: 'b12', card_id: 'B', section: null, label: '12yd Enclosed Skip for Card & Paper Tubes', unit: 'per lift', display_order: 1 },
    { id: 'brent', card_id: 'B', section: null, label: '12yd Enclosed Skip Aluminium Monthly Rental', unit: 'per month', display_order: 2 },
  ],
  values: [['t12', 'T-Z1', '341.0'], ['t12', 'T-Z2', '362.0'], ['t12', 'T-Z3', '400.0'], ['t12e', 'T-Z1', '389'], ['tw', 'T-Z1', '113'], ['trh', 'T-Z1', '147.0'], ['trg', 'T-Z1', '511'], ['tt', 'T-FLAT', '182'],
    ['r8', 'R-Z1', '376.0'], ['p12', 'P-Z1', '273.00'], ['m12', 'M-Z1', '260'], ['b12', 'B-FLAT', '85']].map(([row_id, zone_id, price]) => ({ row_id, zone_id, status: 'price', price }))
    .concat([{ row_id: 'tss', zone_id: 'T-Z1', status: 'call_for_quote', price: null as any }]),
  postcodes: [{ postcode_prefix: 'CV21', zone_code: 'Zone 1', area: 'Rugby' }, { postcode_prefix: 'CV47', zone_code: 'Zone 2', area: null },
    { postcode_prefix: 'NN6 7', zone_code: 'Zone 1', area: 'Crick' }, { postcode_prefix: 'NN6 7', zone_code: 'Zone 3', area: 'Elsewhere' }, { postcode_prefix: 'LE17', zone_code: 'Zone 3 RoRo Only', area: null }],
};
const job = (o: Partial<SkiptrakJob>): SkiptrakJob => ({ job_number: '1', job_date: '2026-10-01', customer: 'Acme Ltd', site: 'Yard', postcode: 'CV21 1AA', container_type: '12 yard', movement_type: 'Exchange', waste_description: 'Mixed Construction & Demolition', ewc: '17 09 04', category: 'Skips', dom_comm: 'COMMERCIAL', haulage: '341', added: null, total: '345.43', invoice_number: null, ...o });
const expect = (actual: any) => ({
  toBe: (v: unknown) => assert.equal(actual, v),
  toEqual: (v: unknown) => assert.deepEqual(actual, v),
  toBeNull: () => assert.equal(actual, null),
  toMatchObject: (v: Record<string, unknown>) => assert.deepEqual(Object.fromEntries(Object.keys(v).map((k) => [k, actual[k]])), v),
});
const one = (o: Partial<SkiptrakJob>) => checkSkiptrakPrices([job(o)], list)[0];
// The same price list, with the portal's fuel surcharge rate for a Skips job in Zone 1.
const fuelList: PriceList = { ...list,
  fuel_rates: [{ effective_from_date: '2026-04-01', vehicle_category: 'Skips', zone: 'Zone 1', surcharge_amount: '4.43', customer_match: null }],
  fuel_zones: [{ zone_name: 'Zone 1', postcodes: ['CV21 1'] }] };

describe('Skiptrak jobs against the portal price list', () => {
  it('reads containers and price-list rows', () => {
    expect(parseContainer('.8 yd Skip DOM')).toMatchObject({ kind: 'skip', size: 8, enclosed: false });
    expect(parseContainer('12 Yard Enc')).toMatchObject({ kind: 'skip', size: 12, enclosed: true });
    expect(parseContainer('35 yard Compactor Ro Ro')).toMatchObject({ kind: 'roro', size: 35, compactor: true });
    expect(parseContainer('Curtain side Trailer').kind).toBeNull();
    expect(parseRateRow('RoRo — Haulage', '20 - 40 YD RoRo Haulage', null)).toMatchObject({ kind: 'roro', groups: [], lift: true });
    expect(parseRateRow('Skip Hire — Plasterboard (inc 1T)', '12 / 14 / 16 YD open', null)).toMatchObject({ sizes: [12, 14, 16], groups: ['plasterboard'], enclosure: 'open' });
    expect(parseRateRow(null, 'Mixed Inert 6yd to CV35 8AR', 'per lift')).toMatchObject({ sizes: [6], postcode: 'CV35 8AR' });
    expect(parseRateRow('Tonnage & Material Rates', 'General Waste', 'per tonne').lift).toBe(false);
  });
  it('matches the trade price exactly for the postcode zone', () => {
    expect(one({})).toMatchObject({ correct: 34100, difference: 0, types: [] });
    expect(one({ postcode: 'CV47 0AL', haulage: '341' })).toMatchObject({ correct: 34100, difference: 0, types: [] });
    expect(one({ container_type: '12 Yard Enc', haulage: '389.00' })).toMatchObject({ correct: 38900, difference: 0 });
  });
  it('uses Zone 1 for Crick and DIRFT, and Zone 3 for other NN6 7 sites', () => {
    for (const site of ['Crick warehouse', 'Warrens Warehouse DIRFT'])
      expect(one({ site, postcode: 'NN6 7GZ' })).toMatchObject({ correct: 34100, difference: 0 });
    expect(one({ site: 'Other village', postcode: 'NN67GZ', haulage: '400' })).toMatchObject({ correct: 40000, difference: 0 });
    expect(one({ site: 'Cricket club', postcode: 'NN6 7GZ', haulage: '341' })).toMatchObject({ correct: 34100, difference: 0 });
  });
  it('ignores unlisted waste but keeps listed waste and missing evidence', () => {
    const jobs = [job({ job_number: '1', ewc: '19 08 05', waste_description: 'Filter Cake' }), job({ job_number: '2' }), job({ job_number: '3', ewc: null, waste_description: null })];
    expect(splitUnlistedWaste(jobs, list).ignored.map(j => j.job_number)).toEqual(['1']);
    expect(checkSkiptrakPrices(jobs, list).map(j => j.job)).toEqual(['3', '2']);
    const withCake = { ...list, rows: [...list.rows, { id: 'cake', card_id: 'B', section: null, label: 'Filter Cake', unit: 'per tonne', display_order: 9 }] };
    expect(splitUnlistedWaste(jobs, withCake).ignored.length).toBe(0);
  });
  it('ignores added costs and totals', () => expect(one({ added: '50', total: '900' }).difference).toBe(0));
  it('uses broker and customer price lists before trade', () => {
    expect(one({ customer: 'Papilo Limited', haulage: '273' })).toMatchObject({ correct: 27300, difference: 0 });
    expect(one({ customer: 'Biffa Waste', haulage: '260' })).toMatchObject({ correct: 26000, difference: 0 });
    expect(one({ customer: 'The Blind Company Ltd', container_type: '12 Yard Enc', ewc: '15 01 01', waste_description: 'Cardboard', haulage: '90' })).toMatchObject({ correct: 8500, difference: 500 });
    // No customer row for general waste: falls back to trade.
    expect(one({ customer: 'The Blind Company Ltd', container_type: '12 Yard Enc', haulage: '389' })).toMatchObject({ correct: 38900 });
  });
  it('takes VAT off the residential list price', () => {
    expect(listPennies('376.0', true)).toBe(31333);
    expect(one({ dom_comm: 'DOMESTIC', container_type: '.8 yd Skip DOM', ewc: '20 03 01', haulage: '313.33' })).toMatchObject({ correct: 31333, difference: 0 });
  });
  it('includes the fuel surcharge in the price checked', () => {
    // The surcharge was charged, so the lift price alone still decides.
    expect(checkSkiptrakPrices([job({ added: '4.43' })], fuelList)[0])
      .toMatchObject({ correct: 34543, charged: 34543, difference: 0, types: [] });
    // The surcharge was not charged, so the job is short by exactly that amount.
    expect(checkSkiptrakPrices([job({})], fuelList)[0])
      .toMatchObject({ correct: 34543, charged: 34100, difference: -443, types: ['Wrong price'] });
    // An added cost that is not the surcharge stays out of the comparison.
    expect(checkSkiptrakPrices([job({ added: '20.00' })], fuelList)[0])
      .toMatchObject({ charged: 34100, difference: -443 });
  });
  it('uses the zone of an accepted matrix price for the fuel surcharge (53735)', () => {
    const southam: PriceList = { ...fuelList,
      zones: [...fuelList.zones, { id: 'R-Z2', card_id: 'R', zone_code: 'Z2' }],
      rows: [...fuelList.rows, { id: 'r12', card_id: 'R', section: 'Skip Hire (inc VAT)', label: '12 cubic yard — General Waste / Construction & Demolition (same for enclosed)', unit: null, display_order: 2 }],
      values: [...fuelList.values, { row_id: 'r12', zone_id: 'R-Z2', status: 'price', price: '460.0' }],
      fuel_rates: [...fuelList.fuel_rates!,
        { effective_from_date: '2026-04-01', vehicle_category: 'Skips', zone: 'Zone 2', surcharge_amount: '6.53', customer_match: null },
        { effective_from_date: '2026-04-01', vehicle_category: 'Skips', zone: 'Zone 3', surcharge_amount: '8.44', customer_match: null }],
      // CV47 0 is not on the skip pricing matrix; the fuel table falls back to Zone 3.
      postcodes: fuelList.postcodes.filter((p) => p.postcode_prefix !== 'CV47'),
      fuel_zones: [{ zone_name: 'Zone 4 RoRo Only', postcodes: ['CV47 0'] }],
    };
    expect(checkSkiptrakPrices([job({ job_number: '53735', customer: 'Clifton Roofing Group Ltd', postcode: 'CV47 0LJ', container_type: '12 yd Skip DOM', dom_comm: 'DOMESTIC', haulage: '383.33', added: '6.53' })], southam)[0])
      .toMatchObject({ correct: 38986, charged: 38986, difference: 0, types: [] });
  });
  it('assumes Trade for a job Skiptrak marks Domestic unless the charge is exactly the residential price', () => {
    const both: PriceList = { ...list,
      rows: [...list.rows, { id: 'r12', card_id: 'R', section: 'Skip Hire (inc VAT)', label: '12 cubic yard — General Waste / Construction & Demolition (same for enclosed)', unit: null, display_order: 2 }],
      values: [...list.values, { row_id: 'r12', zone_id: 'R-Z1', status: 'price', price: '420.0' }] };
    const dom = (haulage: string) => checkSkiptrakPrices([job({ dom_comm: 'DOMESTIC', haulage })], both)[0];
    expect(dom('341')).toMatchObject({ correct: 34100, difference: 0, types: [] });
    expect(dom('350')).toMatchObject({ correct: 35000, difference: 0, types: [] });
    expect(dom('300')).toMatchObject({ correct: 34100, difference: -4100, types: ['Wrong price'] });
  });
  it('adds no fuel surcharge to Reconomy jobs but keeps it for Biffa on the major broker list', () => {
    expect(checkSkiptrakPrices([job({ customer: 'Reconomy (UK) Limited', haulage: '260' })], fuelList)[0])
      .toMatchObject({ correct: 26000, charged: 26000, difference: 0, types: [] });
    expect(checkSkiptrakPrices([job({ customer: 'Biffa Waste', haulage: '260', added: '4.43' })], fuelList)[0])
      .toMatchObject({ correct: 26443, charged: 26443, difference: 0, types: [] });
  });
  it('prices a broker on its broker list even when Skiptrak marks the job Domestic', () =>
    expect(one({ customer: 'Biffa Waste', dom_comm: 'DOMESTIC', haulage: '260' })).toMatchObject({ correct: 26000, difference: 0, types: [] }));
  it('uses the price list chosen for a customer', () => {
    const cox = { customer: 'J E Cox and sons', container_type: '.8 yd Skip DOM', ewc: '20 03 01', haulage: '313.33' };
    expect(checkSkiptrakPrices([job(cox)], list, [], [{ customer: 'j e cox and sons', card_id: 'R' }])[0])
      .toMatchObject({ correct: 31333, difference: 0, types: [] });
    // Without the chosen list, the exact residential matrix price is still accepted.
    expect(checkSkiptrakPrices([job(cox)], list)[0]).toMatchObject({ correct: 31333, difference: 0, types: [] });
  });
  it('accepts a matrix price even when the chosen customer list is unavailable', () => {
    expect(checkSkiptrakPrices([job({})], list, [], [{ customer: 'Acme Ltd', card_id: 'GONE' }])[0])
      .toMatchObject({ correct: 34100, difference: 0, canCheck: true, types: [] });
  });
  it('expects no haulage on collections', () => {
    expect(one({ movement_type: 'Collect', haulage: '0' })).toMatchObject({ correct: 0, difference: 0, types: [] });
    expect(one({ movement_type: 'Collect', haulage: null })).toMatchObject({ charged: 0, difference: 0, types: [] });
    expect(one({ movement_type: 'Collect', haulage: '96' })).toMatchObject({ difference: 9600, types: ['Wrong price'] });
  });
  it('prices RoRo general waste and other RoRo haulage from their own rows', () => {
    expect(one({ container_type: '40 yd Ro Ro', ewc: '20 03 01', haulage: '511' }).difference).toBe(0);
    expect(one({ container_type: '40 yd Ro Ro', ewc: '15 01 01', haulage: '147' }).difference).toBe(0);
    expect(one({ movement_type: 'Wasted', haulage: '113' }).difference).toBe(0);
  });
  it('accepts a relevant price shown anywhere on the matrix, but not an unrelated price', () => {
    expect(one({ postcode: 'B1 1AA', haulage: '341' })).toMatchObject({ correct: 34100, difference: 0, types: [] });
    expect(one({ postcode: 'LE17 4XR', haulage: '341' })).toMatchObject({ correct: 34100, difference: 0, types: [] });
    expect(one({ postcode: 'CV47 0AL', haulage: '999' })).toMatchObject({ correct: 36200, difference: 63700, types: ['Wrong price'] });
    expect(one({ container_type: '12 Yard Enc', haulage: '341' })).toMatchObject({ correct: 38900, difference: -4800, types: ['Wrong price'] });
  });
  it('still checks fuel when the lift price is accepted from another matrix row', () => {
    expect(checkSkiptrakPrices([job({ haulage: '273' })], fuelList)[0])
      .toMatchObject({ correct: 27743, charged: 27300, difference: -443, types: ['Wrong price'] });
    expect(checkSkiptrakPrices([job({ haulage: '273', added: '4.43' })], fuelList)[0])
      .toMatchObject({ correct: 27743, charged: 27743, difference: 0, types: [] });
  });
  it('never guesses when the price is not shown anywhere relevant', () => {
    for (const o of [{ postcode: 'B1 1AA', haulage: '999' }, { ewc: null, waste_description: null }, { container_type: 'Curtain side Trailer' }, { movement_type: 'Wait/Load' },
      { job_date: '2027-04-01' }, { container_type: '20 yd Ro Ro', ewc: '17 05 04' }, { postcode: 'LE17 4XR', haulage: '999' }] as Partial<SkiptrakJob>[]) {
      expect(one(o)).toMatchObject({ correct: null, difference: null, canCheck: false, types: ["Can't check"] });
    }
  });
  it('flags zero haulage and duplicates', () => {
    expect(one({ haulage: '0' }).types).toEqual(['Invalid price', 'Wrong price']);
    expect(checkSkiptrakPrices([job({}), job({ job_number: '2' })], list).every((r) => r.types.includes('Possible duplicate'))).toBe(true);
  });
  it('ignores every job for a skip done more than three times', () => {
    const recurring = ['1', '2', '3', '4'].map((job_number) => job({ job_number }));
    const other = job({ job_number: '5', site: 'Another site' });
    expect(splitRecurringSkips(recurring).ignored.length).toBe(4);
    expect(splitRecurringSkips(recurring.slice(0, 3)).included.length).toBe(3);
    expect(checkSkiptrakPrices([...recurring, other], list).map((r) => r.job)).toEqual(['5']);
  });
  it('does not combine different customers, sites, containers or blank locations', () => {
    const jobs = [
      ...['1', '2', '3', '4'].map((job_number) => job({ job_number, site: '' })),
      ...['5', '6', '7', '8'].map((job_number) => job({ job_number, customer: `Other customer ${job_number}` })),
      ...['9', '10', '11'].map((job_number) => job({ job_number, site: 'Other site' })),
      job({ job_number: '12', site: 'Other site', container_type: '8 yard' }),
    ];
    expect(splitRecurringSkips(jobs).ignored.length).toBe(0);
  });
  it('ignores a job done more than three times at that price, and keeps one done three times or fewer', () => {
    const jobs = [job({ job_number: '1' }), job({ job_number: '2' }), job({ job_number: '3' })];
    const split = splitRepeatedPrices(jobs, { '1': 4, '2': 3 });
    expect(split.ignored.map((j) => j.job_number)).toEqual(['1']);
    expect(split.included.map((j) => j.job_number)).toEqual(['2', '3']);
    expect(checkSkiptrakPrices(jobs, list, [], [], { '1': 4, '2': 3 }).map((r) => r.job).sort()).toEqual(['2', '3']);
  });
  it('starts the automatic Skiptrak view on 1 December 2026', () => expect(SKIPTRAK_FROM).toBe('2026-12-01'));
  it('puts the most recent jobs first', () => {
    const results = checkSkiptrakPrices([
      job({ job_number: '2', job_date: '2026-12-01' }),
      job({ job_number: '9', job_date: '2026-12-03' }),
      job({ job_number: '10', job_date: '2026-12-03' }),
    ], list);
    expect(results.map((r) => r.job)).toEqual(['10', '9', '2']);
  });
});

describe('bespoke-pricing customers', () => {
  it('leaves out every job for a customer marked bespoke and checks everyone else', () => {
    const jobs = [job({ job_number: '1', customer: 'Forward Waste Management Ltd' }), job({ job_number: '2', customer: 'forward waste management ltd ' }), job({ job_number: '3', customer: 'Acme Ltd' })];
    const overrides = [{ customer: 'Forward Waste Management Ltd', card_id: BESPOKE_PRICING }];
    assert.deepEqual(splitBespokeCustomers(jobs, overrides).ignored.map((j) => j.job_number), ['1', '2']);
    assert.deepEqual(checkSkiptrakPrices(jobs, list, [], overrides).map((r) => r.job), ['3']);
  });
});
