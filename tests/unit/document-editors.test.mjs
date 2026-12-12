import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import 'fake-indexeddb/auto';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createEmptyBizState } from '../../src/core/bizmitraStore.js';
import { createBusinessDraft, saveBusinessDocument } from '../../src/core/businessDocuments.js';
import { normalizeNoteDocument } from '../../src/core/noteDocument.js';
import { computeContentSha256, buildOcrCacheKey, saveCachedOcrResult } from '../../src/utils/whatsappBatchStore.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = resolve('node_modules/.cache/formmitra-editor-tests/editors.mjs');
await mkdir(resolve(output, '..'), { recursive: true });
await build({ stdin: { contents: "export {default as Note} from './src/components/NoteExcelTool.jsx'; export {default as Business} from './src/components/BusinessDocumentWorkspace.jsx';", resolveDir: process.cwd() },
  outfile: output, bundle: true, packages: 'external', platform: 'node', format: 'esm', logLevel: 'silent',
  plugins: [{ name:'vite-asset-urls', setup(builder) {
    builder.onResolve({filter:/\?url$/},args=>({path:args.path,namespace:'asset-url'}));
    builder.onLoad({filter:/.*/,namespace:'asset-url'},args=>({contents:`export default ${JSON.stringify(args.path.replace(/\?url$/,''))};`,loader:'js'}));
  }}] });
const { Note, Business } = await import(pathToFileURL(output).href);
const delay = () => new Promise(resolve => setTimeout(resolve, 20));
const click = async node => act(async () => { node.props.onClick(); });
const change = async (node, value) => act(async () => { node.props.onChange({ target: { value, checked: value } }); });
const button = (renderer, text) => renderer.root.findAllByType('button').find(node => node.children.includes(text));
const field = (renderer, label) => renderer.root.find(node => ['input','textarea'].includes(node.type) && node.props['aria-label'] === label);

test('real React editors share quotation, Word and Excel edits, restore saved quotes, and expose every export without a browser', async () => {
  const contentHash = 'handwritten-layout-regression';
  const key = await computeContentSha256(contentHash);
  const raw = normalizeNoteDocument({ kind: 'table', header: { title: 'Original heading', invocation: 'श्री गणेशाय नमः', date: '11-12-26', customerName: 'Original customer' },
    rows: [{ id:'a',item:'Wardrobe',measure:`7\'-0"x6\'-0"`,qty:null,rateMin:null,amount:71000 },{ id:'b',item:'Tempo',qty:6,rateMin:null,amount:3000 },{id:'c',item:'Tiles',qty:null,rateMin:null,amount:25000}],
    footer: { grandTotal:99000 }, docBlocks:[], pageReports:[] });
  await saveCachedOcrResult(buildOcrCacheKey({ contentHash:key,pageIndex:1,lang:'eng+hin',mode:'local',kind:'doc-structured-v15' }), raw);
  const files = [{id:'photo',contentHash,file:new File(['cached source'], 'note.png', {type:'image/png'})}];
  let observed, renderer;
  function Harness() {
    const [state,setState] = React.useState(() => { const next=createEmptyBizState();next.businessProfile.workType='Medical / Pharmacy';return next; });
    const [edits,setEdits] = React.useState({});
    const [mode,setMode] = React.useState('excel'); observed=state;
    return React.createElement(Note,{t:{lowQualitySub:'Please review the missing fields or upload a clearer photo.'},customerFiles:files,aiEnabled:false,mode,setMode,
      savedEditsByDocKey:edits,onUpdateEdits:(id,note)=>setEdits(previous=>({...previous,[id]:note})),
      renderBusinessWorkspace:scan=>React.createElement(Business,{state,setState,scan,t:{},lang:'en'})});
  }
  await act(async()=>{renderer=create(React.createElement(Harness));});
  for(let i=0;i<5&&!renderer.root.findAll(node=>node.props['data-testid']==='business-draft').length;i++) await act(delay);
  assert.equal(field(renderer,'Customer name').props.value,'Original customer');
  assert.equal(field(renderer,'Amount 1').props.value,71000);
  await change(field(renderer,'Amount 1'),'72000');
  await click(button(renderer,'Editable Word'));
  assert.equal(field(renderer,'Amount, row 1').props.value,'72000');
  await change(field(renderer,'Amount, row 1'),'71000');
  await click(button(renderer,'Excel Table'));
  assert.equal(String(field(renderer,'Amount, row 1').props.value),'71000');
  await click(button(renderer,'Quotation'));
  assert.equal(String(field(renderer,'Amount 1').props.value),'71000');
  assert.ok(button(renderer,'Word')); assert.ok(button(renderer,'Excel')); assert.ok(button(renderer,'WhatsApp'));
  await click(button(renderer,'Save as Business Quotation'));
  assert.equal(observed.quotations.length,1);
  assert.equal(observed.quotations[0].total,99000);
  assert.ok(button(renderer,'Word')); assert.ok(button(renderer,'Excel')); assert.ok(button(renderer,'WhatsApp'));
  await click(button(renderer,'Editable Word'));
  await change(field(renderer,'Amount, row 1'),'72000');
  await click(button(renderer,'Quotation'));
  assert.equal(String(field(renderer,'Amount 1').props.value),'72000');
  await click(button(renderer,'Save as Business Quotation'));
  const textOf=node=>node.children.map(child=>typeof child==='string'?child:textOf(child)).join('');
  const confirmMismatchBtn=renderer.root.findAllByType('button').find(node=>textOf(node).includes('Confirm & Save Entry'));
  assert.ok(confirmMismatchBtn,'prompts inline when written total differs from edited row sum');
  await click(confirmMismatchBtn);
  assert.equal(observed.quotations.length,1,'editing never duplicates a saved quotation');
  assert.equal(observed.quotations[0].total,100000);
  const previousConfirm=globalThis.confirm; globalThis.confirm=()=>true;
  try { await click(renderer.root.findAllByType('button').find(node=>node.props['aria-label']==='Remove')); }
  finally { globalThis.confirm=previousConfirm; }
  assert.ok(observed.quotations[0].deletedAt);
  await act(async()=>renderer.unmount());
});

test('restoring quotation B then resetting its OCR cannot copy source A into B',async()=>{
  const hash='source-A',key=await computeContentSha256(hash);
  const a=normalizeNoteDocument({kind:'table',header:{title:'Source A'},rows:[{id:'a',item:'Work A',amount:100}],footer:{grandTotal:100},docBlocks:[]});
  const b=normalizeNoteDocument({kind:'table',header:{title:'Source B'},rows:[{id:'b',item:'Work B',amount:200}],footer:{grandTotal:200},docBlocks:[]});
  await saveCachedOcrResult(buildOcrCacheKey({contentHash:key,pageIndex:1,lang:'eng+hin',mode:'local',kind:'doc-structured-v15'}),a);
  const files=[{id:'a',contentHash:hash,file:new File(['a'],'a.png',{type:'image/png'})}];
  const saved=saveBusinessDocument(createEmptyBizState(),{...createBusinessDraft({...b,sourceNote:b,sourceDocKey:'source-B',writtenTotal:200},{}),reviewed:true});
  let renderer;
  function Harness(){const[state,setState]=React.useState(saved.state);const[edits,setEdits]=React.useState({});const[mode,setMode]=React.useState('excel');return React.createElement(Note,{t:{},customerFiles:files,aiEnabled:false,mode,setMode,savedEditsByDocKey:edits,onUpdateEdits:(id,note)=>setEdits(prev=>({...prev,[id]:note})),renderBusinessWorkspace:scan=>React.createElement(Business,{state,setState,scan,t:{}})});}
  await act(async()=>{renderer=create(React.createElement(Harness));});
  for(let i=0;i<5&&!renderer.root.findAll(node=>node.props['data-testid']==='business-draft').length;i++)await act(delay);
  const text=node=>node.children.map(child=>typeof child==='string'?child:text(child)).join('');
  await click(renderer.root.findAllByType('button').find(node=>text(node).includes(saved.document.quoteNo)));
  await click(button(renderer,'Excel Table'));
  assert.equal(field(renderer,'Item, row 1').props.value,'Work B');
  await click(button(renderer,'Reset to Raw OCR'));
  assert.equal(field(renderer,'Item, row 1').props.value,'Work B');
  await act(async()=>renderer.unmount());
});
