import {it} from 'node:test';
import assert from 'node:assert/strict';
import {mapPricingRows} from './pricing-checker-files';
it('maps source rows, preserves unreadable rows and skips empty rows',()=>{
 const sheet={name:'Jobs',headers:['Job','Date','Customer','Service','Skip','Waste','Price'],rows:[['1','30/12/2026','Acme','Exchange','8yd','General','100'],['2','bad','Acme','Exchange','8yd','General','100'],['','','','','','','']]};
 const r=mapPricingRows(sheet,{job:'0',date:'1',customer:'2',service:'3',skip:'4',waste:'5',charged:'6'},'jobs');
 assert.equal(r.rows.length,1);assert.equal(r.rows[0].fields.date,'2026-12-30');assert.equal(r.unreadable[0].row,3);assert.match(r.unreadable[0].reason,/date/);
});
it('reads Excel date serials as calendar dates',()=>{
 const r=mapPricingRows({name:'Prices',headers:[],rows:[['Exchange','8yd','General',100,'per job',46386]]},{service:'0',skip:'1',waste:'2',rate:'3',unit:'4',from:'5'},'prices');
 assert.equal(r.rows[0].fields.from,'2026-12-30');
});
