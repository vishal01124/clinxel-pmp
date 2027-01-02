export type Payment={reference:string;amount:number|string;currency:string;invoice_id?:string}
const norm=(s:string)=>s.trim().toUpperCase();
const cents=(x:string|number)=>/^\d{1,11}(?:\.\d{1,2})?$/.test(String(x).trim())?Math.round(Number(x)*100):NaN;
export function reconcileBank(text:string,ledger:Payment[]){
 const lines=text.trim().split(/\r?\n/).filter(x=>x.trim());if(lines.length>1001)throw Error('Maximum 1,000 statement rows.');
 if(lines[0]?.trim().toLowerCase()!=='reference,amount,currency')throw Error('Use CSV header: reference,amount,currency');
 const bank=lines.slice(1).map((line,i)=>{const cells=line.split(',').map(x=>x.trim());if(cells.length!==3||!cells[0]||!Number.isFinite(cents(cells[1]))||cents(cells[1])<=0||!/^[A-Za-z]{3}$/.test(cells[2]))throw Error('Invalid CSV row '+(i+2));return {reference:cells[0],amount:Number(cells[1]),currency:norm(cells[2])}});
 const count=new Map<string,number>();for(const b of bank)count.set(norm(b.reference),(count.get(norm(b.reference))||0)+1);
 const rows=bank.map(b=>{const match=ledger.filter(x=>norm(x.reference)===norm(b.reference)),p=match[0];return {Reference:b.reference,Currency:b.currency,'Bank amount':b.amount,'Ledger amount':p?Number(p.amount):null,Invoice:p?.invoice_id||'',Status:count.get(norm(b.reference))!>1?'Duplicate bank reference':match.length>1?'Duplicate ledger reference':!p?'Unmatched bank payment':norm(p.currency)!==b.currency?'Currency mismatch':cents(p.amount)!==cents(b.amount)?'Amount mismatch':'Matched'}});
 for(const p of ledger)if(!count.has(norm(p.reference)))rows.push({Reference:p.reference,Currency:p.currency,'Bank amount':Number.NaN,'Ledger amount':Number(p.amount),Invoice:p.invoice_id||'',Status:'Not on statement'});
 return rows.map(r=>({...r,'Bank amount':Number.isNaN(r['Bank amount'])?null:r['Bank amount']}));
}
