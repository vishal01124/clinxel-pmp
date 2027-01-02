import type {PortableCrfDraft} from './crfEditor';
import type {SmartField} from '../../server/services/smartCrf';
const esc=(x:unknown)=>String(x??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[s]!));
export function blankLines(drafts:PortableCrfDraft[],annotated:boolean){
 const lines:{text:string;heading?:boolean}[]=[{text:'VILOKZENT · Blank '+(annotated?'annotated ':'')+'Case Report Form',heading:true},{text:'DRAFT · Protocol review and approval required. No patient records included.'}];
 for(const d of drafts){
  lines.push({text:d.title+' | '+(d.visit_code||'Visit pending'),heading:true},{text:d.code+' · Protocol: '+(d.source_ref||'Not confirmed')+(d.visit_day?' · Day '+d.visit_day:'')});
  let previous='';
  function fields(items:SmartField[],prefix=''){for(const f of items){
   const key=prefix+f.key;if(f.section&&f.section!==previous){lines.push({text:f.section,heading:true});previous=f.section;}
   lines.push({text:f.label+(f.labels?.hi?' / '+f.labels.hi:'')+(f.labels?.gu?' / '+f.labels.gu:'')+(f.required?' *':'')+(f.unit?' ('+f.unit+')':'')+(annotated?' ['+key+']':'')});
   if(f.visible_when)lines.push({text:'Show when: '+prefix+f.visible_when.field+' = '+f.visible_when.equals});
   if(f.compare)lines.push({text:'Check: '+f.compare.operator+' '+prefix+f.compare.field});
   if(f.options)lines.push({text:f.options.map(o=>'☐ '+o).join('    ')});
   else if(f.type==='repeat'){lines.push({text:'Repeat one row/group per applicable record.'});fields(f.columns||[],key+'[].');}
   else if(['bmi','bsa','score'].includes(f.type))lines.push({text:'Calculated: __________________   (not manually entered)'});
   else lines.push({text:'________________________________________'});
   if(annotated){if(f.help)lines.push({text:'Help: '+f.help});if(f.formula_ref)lines.push({text:'Calculation reference: '+f.formula_ref});if(f.source)lines.push({text:'Source: '+f.source});}
  }}
  fields(d.fields);
 }
 return lines;
}
export function printBlank(drafts:PortableCrfDraft[],annotated:boolean){
 const win=window.open('','_blank');if(!win)throw Error('Allow pop-ups to open the printable CRF.');
 win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>VILOKZENT blank CRF</title><style>@page{size:A4;margin:17mm}body{font:12pt Arial,sans-serif;color:#182c38;max-width:210mm;margin:20px auto;padding:12px}h2{color:#086d65;font-size:16pt;page-break-after:avoid;border-bottom:1px solid #bdd4d1;padding-bottom:5px}p{margin:6px 0;overflow-wrap:anywhere;page-break-inside:avoid}@media print{button{display:none}body{margin:0;padding:0}}</style></head><body><button onclick="window.print()">Print / Save as PDF</button>'+blankLines(drafts,annotated).map(l=>l.heading?'<h2>'+esc(l.text)+'</h2>':'<p>'+esc(l.text)+'</p>').join('')+'</body></html>');win.document.close();win.opener=null;
}
const utf8=new TextEncoder();
const crc=(b:Uint8Array)=>{let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0};
function zip(files:Record<string,string>){const chunks:Uint8Array[]=[],directory:Uint8Array[]=[];let offset=0;for(const [name,value] of Object.entries(files)){const n=utf8.encode(name),b=utf8.encode(value),sum=crc(b),h=new Uint8Array(30+n.length),d=new DataView(h.buffer);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint32(14,sum,true);d.setUint32(18,b.length,true);d.setUint32(22,b.length,true);d.setUint16(26,n.length,true);h.set(n,30);chunks.push(h,b);const ch=new Uint8Array(46+n.length),v=new DataView(ch.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint32(16,sum,true);v.setUint32(20,b.length,true);v.setUint32(24,b.length,true);v.setUint16(28,n.length,true);v.setUint32(42,offset,true);ch.set(n,46);directory.push(ch);offset+=h.length+b.length;}const size=directory.reduce((t,b)=>t+b.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,directory.length,true);e.setUint16(10,directory.length,true);e.setUint32(12,size,true);e.setUint32(16,offset,true);const out=new Uint8Array(offset+size+22);let p=0;for(const b of [...chunks,...directory,end]){out.set(b,p);p+=b.length;}return out;}
export function blankWord(drafts:PortableCrfDraft[],annotated:boolean){
 const paras=blankLines(drafts,annotated).map(l=>'<w:p><w:r>'+(l.heading?'<w:rPr><w:b/><w:color w:val="086D65"/><w:sz w:val="32"/></w:rPr>':'')+'<w:t xml:space="preserve">'+esc(l.text)+'</w:t></w:r></w:p>').join('');
 return zip({'[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>','_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>','word/document.xml':'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paras+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:bottom="900" w:left="900" w:right="900"/></w:sectPr></w:body></w:document>'});
}
export function downloadWord(drafts:PortableCrfDraft[],annotated:boolean){
 const bytes=blankWord(drafts,annotated),blob=new Blob([new Uint8Array(bytes).buffer],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='VILOKZENT-'+(annotated?'annotated-':'blank-')+'CRF.docx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
