import * as XLSX from 'xlsx';
import { calendarDate, validateRow, type Fields, type AuditRow } from './pricing-checker';
export type FileSheet={name:string;headers:string[];rows:unknown[][]};
export async function readPricingFile(file:File):Promise<FileSheet[]> {
 if(!/\.(csv|xlsx|xls)$/i.test(file.name))throw new Error('Choose a CSV, XLS or XLSX file.');
 if(file.size>10*1024*1024)throw new Error('Use a file smaller than 10 MB.');
 const book=XLSX.read(await file.arrayBuffer(),{type:'array',raw:true});
 return book.SheetNames.map(name=>{const grid=XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name],{header:1,defval:'',blankrows:true});const headers=(grid[0]||[]).map((h,i)=>String(h||`Column ${i+1}`));return {name,headers,rows:grid.slice(1)};});
}
export function mapPricingRows(sheet:FileSheet,mapping:Fields,kind:'jobs'|'prices') {
 const rows:AuditRow[]=[],unreadable:{row:number;reason:string;fields:Fields}[]=[];
 if(sheet.rows.length>20000)throw new Error('Split files into at most 20,000 rows per upload. Nothing has been saved.');
 sheet.rows.forEach((raw,i)=>{if(raw.every(v=>String(v??'').trim()===''))return;const fields:Fields={};for(const [field,index] of Object.entries(mapping)){
 const value=raw[Number(index)];let text=value==null?'':String(value).trim();
 if(['date','from','to'].includes(field)&&typeof value==='number'){const d=XLSX.SSF.parse_date_code(value);if(d)text=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;}
 if(['date','from','to'].includes(field)&&text)text=calendarDate(text)||text;
 fields[field]=text;
 }
 const errors=validateRow(kind,fields);if(errors.length)unreadable.push({row:i+2,reason:errors.join('; '),fields});else rows.push({row:i+2,fields});});return {rows,unreadable};
}
export function exportPricing(rows:Record<string,unknown>[]) {
 const book=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'Pricing checks');
 const blob=new Blob([XLSX.write(book,{type:'array',bookType:'xlsx'})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Pricing-Checker.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
