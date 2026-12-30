import { parseLoadReportDate } from './load-report-dates';
export type Fields = Record<string, string>;
export type AuditRow = { row: number; fields: Fields };
export type ExtraRule = { id: string; name: string; customer: string; service: string; skip: string; waste: string; amount: string };
export const JOB_FIELDS = ['job','date','customer','service','skip','waste','weight','quantity','charged','extras'] as const;
export const PRICE_FIELDS = ['customer','service','skip','waste','rate','unit','from','to'] as const;
export const FIELD_LABELS: Fields = {job:'Job number',date:'Job date',customer:'Customer',service:'Service',skip:'Skip size',waste:'Waste type',weight:'Weight (tonnes)',quantity:'Quantity',charged:'Price charged (ex VAT)',extras:'Extra charges',rate:'Agreed price (ex VAT)',unit:'Unit (per job / per tonne)',from:'Valid from',to:'Valid to'};
export const key = (s: string = '') => s.trim().replace(/\s+/g,' ').toLowerCase();
// Decimal strings -> exact integer fractions; no floating-point price comparisons.
export function decimal(s: string): {n: bigint; d: bigint} | null {
  const clean = String(s ?? '').trim().replace(/^£\s*/, '').replace(/,/g,'');
  if (!/^-?\d+(\.\d{1,8})?$/.test(clean)) return null;
  const [a,b=''] = clean.split('.'); const d=10n ** BigInt(b.length);
  return {n: BigInt(a)*d + BigInt(b || '0')*(clean.startsWith('-') ? -1n:1n), d};
}
function rounded(n: bigint,d: bigint) { const sign=n<0n?-1n:1n; const a=n*sign; return sign*((a+d/2n)/d); }
export function pennies(s: string): number | null { const v=decimal(s); if(!v || v.n*100n % v.d!==0n) return null; const n=Number(v.n*100n/v.d); return Number.isSafeInteger(n)?n:null; }
export function rateCharge(rate: string, weight = '1'): number | null { const r=decimal(rate),w=decimal(weight); if(!r || !w || r.n<0n || w.n<0n) return null; const n=Number(rounded(r.n*w.n*100n,r.d*w.d)); return Number.isSafeInteger(n)?n:null; }
export function calendarDate(s: string): string | null {
  let m=s.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/); let y:number,mo:number,d:number;
  if(m) [,y,mo,d]=m.map(Number); else {m=s.trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); if(!m)return null; d=+m[1];mo=+m[2];y=+m[3];}
  const iso=`${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`; return parseLoadReportDate(iso)?iso:null;
}
export function priceUnit(s:string) { const v=key(s); return ['per job','job'].includes(v)?'job':['per tonne','tonne','per ton','ton'].includes(v)?'tonne':null; }
export function validateRow(kind:'jobs'|'prices', f:Fields): string[] {
  const errors:string[]=[];
  for(const field of kind==='jobs'?['job','customer','service','skip','waste']:['service','skip','waste','rate','unit','from']) if(!f[field]?.trim()) errors.push(`${FIELD_LABELS[field]} is missing`);
  if(kind==='jobs') {if(!calendarDate(f.date||''))errors.push('Job date cannot be read (use DD/MM/YYYY or YYYY-MM-DD)'); if(f.charged?.trim() && pennies(f.charged)===null) errors.push('Price charged must be a readable amount in pounds and pennies'); if(f.weight?.trim() && !decimal(f.weight)) errors.push('Weight cannot be read');}
  else {if(!priceUnit(f.unit||''))errors.push('Unit must be per job or per tonne'); if(!decimal(f.rate||'') || decimal(f.rate||'')!.n<0n)errors.push('Agreed price cannot be read or is negative'); const from=calendarDate(f.from||''),to=f.to?.trim()?calendarDate(f.to):null; if(!from)errors.push('Valid from cannot be read'); if(f.to?.trim()&&!to)errors.push('Valid to cannot be read'); if(from&&to&&to<from) errors.push('Valid to is before valid from');}
  return errors;
}
export type AuditResult = {row:number; job:string; date:string; customer:string; types:string[]; charged:number|null; correct:number|null; difference:number|null; reason:string; canCheck:boolean};
const matches = (j:Fields,p:Fields)=>['service','skip','waste'].every(k=>key(j[k])===key(p[k]));
function charge(j:Fields,p:Fields) {return priceUnit(p.unit)==='job'?rateCharge(p.rate):rateCharge(p.rate,j.weight||'');}
export function checkPrices(jobs:AuditRow[],prices:AuditRow[],rules:ExtraRule[]=[]):AuditResult[] {
  const byService=new Map<string,Fields[]>();
  const matchKey=(f:Fields)=>JSON.stringify(['service','skip','waste'].map(k=>key(f[k])));
  for(const {fields:p} of prices){const k=matchKey(p);byService.set(k,[...(byService.get(k)||[]),p]);}
  const duplicates=new Map<string,number>();
  for(const {fields:j} of jobs){const c=pennies(j.charged);if(c===null)continue;const k=JSON.stringify([key(j.customer),calendarDate(j.date),key(j.service),c]);duplicates.set(k,(duplicates.get(k)||0)+1);}
  return jobs.map(({row,fields:j})=>{
    const date=calendarDate(j.date)||'',charged=pennies(j.charged),types:string[]=[],reasons:string[]=[];
    const candidates=(byService.get(matchKey(j))||[]).filter(p=>matches(j,p)&&(key(p.customer)===''||key(p.customer)===key(j.customer)));
    const valid=candidates.filter(p=>p.from<=date&&(!p.to||date<=p.to));
    const own=valid.filter(p=>key(p.customer)===key(j.customer));const selected=own.length?own:valid.filter(p=>!key(p.customer));
    let correct:number|null=null;
    if(selected.length!==1){types.push("Can't check");reasons.push(selected.length?'More than one agreed price matches this job date. Resolve the price-list overlap.':'No agreed price matches the customer, service, skip size, waste type and job date.');}
    else {correct=charge(j,selected[0]);if(correct===null){types.push("Can't check");reasons.push('A readable, non-negative weight in tonnes is required for this per-tonne price.');}}
    if(charged===null||charged<=0){types.push('Invalid price');reasons.push(charged===null?'Price charged is blank or unreadable.':charged===0?'Price charged is £0.':'Price charged is negative.');}
    const difference=correct!==null&&charged!==null?charged-correct:null;
    if(difference!==null&&difference!==0){types.push('Wrong price');reasons.push(`Base price differs from the ${own.length?'customer':'standard'} agreed ${priceUnit(selected[0].unit)==='tonne'?'weight charge':'per-job charge'}. Extras are excluded.`);
      if(candidates.some(p=>p.to&&p.to<date&&charge(j,p)===charged)){types.push('Old price');reasons.push('The charged amount matches an expired price after its valid-to date.');}}
    const dk=JSON.stringify([key(j.customer),date,key(j.service),charged]);if(charged!==null&&(duplicates.get(dk)||0)>1){types.push('Possible duplicate');reasons.push('Another uploaded row has the same customer, date, service and base price.');}
    const expected=rules.filter(r=>['customer','service','skip','waste'].every(k=>!key(r[k])||key(r[k])===key(j[k])));
    const extra=pennies(j.extras||'');const extraTotal=expected.reduce((s,r)=>s+(pennies(r.amount)||0),0);
    if(expected.length&& (extra===null||extra<extraTotal)){types.push('Missing extra');reasons.push(`Expected extras (${expected.map(r=>r.name).join(', ')}) total £${(extraTotal/100).toFixed(2)}; recorded extras are ${extra===null?'blank/unreadable':`£${(extra/100).toFixed(2)}`}. This does not change the base-price difference.`);}
    return {row,job:j.job,date,customer:j.customer,types,charged,correct,difference,reason:reasons.join(' ')||'Base price exactly matches the agreed price.',canCheck:correct!==null&&charged!==null};
  }).sort((a,b)=>Math.abs(b.difference||0)-Math.abs(a.difference||0)||a.row-b.row);
}
export function auditTotals(rows:AuditResult[]) {return {checked:rows.filter(r=>r.canCheck).length,wrong:rows.filter(r=>r.types.includes('Wrong price')||r.types.includes('Invalid price')).length,cant:rows.filter(r=>!r.canCheck).length,under:rows.reduce((s,r)=>s+(r.difference!==null&&r.difference<0?-r.difference:0),0),over:rows.reduce((s,r)=>s+(r.difference!==null&&r.difference>0?r.difference:0),0)};}
export const money=(n:number|null)=>n===null?'Not recorded':new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(n/100);
