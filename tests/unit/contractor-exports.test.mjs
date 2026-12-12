import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { example } from '../fixtures/contractor-note.mjs';
import { createEmptyBizState } from '../../src/core/bizmitraStore.js';
import { createBusinessDraft, saveBusinessDocument, businessDocumentPayload } from '../../src/core/businessDocuments.js';
import { normalizeNoteDocument } from '../../src/core/noteDocument.js';
import { exportTableToXlsx, exportTableToDocx, exportTableToPdf } from '../../src/utils/tableExport.js';

function zipEntry(bytes, name) {
  const data=Buffer.from(bytes);
  for(let i=0;i<data.length-46;i++) if(data.readUInt32LE(i)===0x02014b50) {
    const length=data.readUInt16LE(i+28), extra=data.readUInt16LE(i+30),comment=data.readUInt16LE(i+32);
    if(data.subarray(i+46,i+46+length).toString()===name) {
      const offset=data.readUInt32LE(i+42),start=offset+30+data.readUInt16LE(offset+26)+data.readUInt16LE(offset+28);
      const content=data.subarray(start,start+data.readUInt32LE(i+20));
      return (data.readUInt16LE(i+10)===8?inflateRawSync(content):content).toString();
    }
    i+=45+length+extra+comment;
  }
  throw new Error(`Missing ZIP entry ${name}`);
}
const xmlText = xml => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m=>m[1]).join(' ')
  .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
const flat = text => String(text).replace(/\s+/gu,'');
const font = await readFile(new URL('../../public/fonts/NotoSansDevanagari-Regular.ttf',import.meta.url));

for(const kind of ['scan','quotation','invoice']) test(`actual ${kind} DOCX, XLSX and PDF retain the example's full descriptions, dimensions, recipient/date and 99000 total`,async()=>{
  const note=normalizeNoteDocument(example());
  note.docBlocks.push({id:'terms',type:'paragraph',text:'Original additional scope — do not rewrite this sentence.'});
  let payload={...note,mode:'word',lang:'original'};
  if(kind!=='scan') {
    const draft={...createBusinessDraft({...note,sourceNote:note,outputLang:'original',writtenTotal:99000},{}),kind:kind==='invoice'?'invoice':'quotation',reviewed:true};
    const saved=saveBusinessDocument(createEmptyBizState(),draft);
    assert.deepEqual(saved.errors,[]);
    payload=businessDocumentPayload(saved.state,{kind:kind==='invoice'?'invoice':'quotation',id:saved.document.id},{lang:'original'});
  }
  const xlsx=await exportTableToXlsx({...payload,includeFormulas:true});
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(xlsx.bytes));
  const cells=[];workbook.worksheets[0].eachRow(row=>row.eachCell(cell=>cells.push(cell.value)));
  const excelText=cells.map(cell=>typeof cell==='object'?JSON.stringify(cell):cell).join(' ');
  const docx=await exportTableToDocx(payload);
  const wordText=xmlText(zipEntry(docx.bytes,'word/document.xml'));
  const pdf=await exportTableToPdf(payload,font);
  const reader=await getDocument({data:new Uint8Array(pdf.bytes),useSystemFonts:true,disableFontFace:true}).promise;
  let pdfText='';for(let page=1;page<=reader.numPages;page++)pdfText+=(await (await reader.getPage(page)).getTextContent()).items.map(item=>item.str).join(' ');
  await reader.destroy();
  for(const [format,text] of [['Excel',excelText],['Word',wordText],['PDF',pdfText]]) {
    for(const expected of ['Original customer','11-12-26',`7\'-0"x6\'-0"`,'Children wardrobe cupboard',example().rows[2].item,'Original additional scope']) {
      assert.ok(flat(text).includes(flat(expected)),`${format} dropped ${expected}`);
    }
    assert.match(text.replace(/,/g,''),/99000/);
    assert.ok(!text.includes('Medical / Pharmacy'));
  }
  assert.ok(cells.includes(71000));assert.ok(cells.includes(3000));assert.ok(cells.includes(25000));
});

test('seller info stays in top header and address or grand total never duplicate below quotation Excel or PDF', async () => {
  const state = createEmptyBizState();
  state.businessProfile = { ...state.businessProfile, name: 'Shree Sai Interiors', phone: '9820012345' };
  const note = normalizeNoteDocument(example());
  const draft = { ...createBusinessDraft({ ...note, sourceNote: note, writtenTotal: 99000 }, state.businessProfile), reviewed: true };
  const saved = saveBusinessDocument(state, draft);
  const payload = businessDocumentPayload(saved.state, { kind: 'quotation', id: saved.document.id }, { lang: 'en' });

  const xlsx = await exportTableToXlsx({ ...payload, includeFormulas: true });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(xlsx.bytes));
  const rowTexts = [];
  workbook.worksheets[0].eachRow((row) => {
    const vals = [];
    row.eachCell((cell) => vals.push(typeof cell.value === 'object' && cell.value?.result != null ? cell.value.result : cell.value));
    rowTexts.push(vals.join(' '));
  });
  const sellerIdx = rowTexts.findIndex((t) => t.includes('Shree Sai Interiors'));
  const grandTotalIdx = rowTexts.findIndex((t) => t.includes('Grand Total'));
  assert.ok(sellerIdx >= 0 && sellerIdx < grandTotalIdx, 'Seller header must appear above table, not below Grand Total');
  assert.equal(rowTexts.filter((t) => t.includes('Original address')).length, 1, 'Address must appear once in Excel');
  assert.equal(rowTexts.slice(grandTotalIdx + 1).some((t) => t.includes('Total:')), false, 'Do not duplicate Total row below Grand Total');

  const pdf = await exportTableToPdf(payload, font);
  const reader = await getDocument({ data: new Uint8Array(pdf.bytes), useSystemFonts: true, disableFontFace: true }).promise;
  let pdfText = '';
  for (let p = 1; p <= reader.numPages; p++) pdfText += (await (await reader.getPage(p)).getTextContent()).items.map((item) => item.str).join(' ');
  await reader.destroy();
  assert.equal((pdfText.match(/Original address/g) || []).length, 1, 'Address must appear once in PDF');
});
