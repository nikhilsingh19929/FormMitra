import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCrossDocumentComparison, crossCheckValuesAndTotals } from '../../src/utils/docPipeline.js';
import { addLedgerEntry, exportLedgerCsv, removeLedgerEntry, summarizeLedger } from '../../src/utils/operatorLedger.js';
import { combineAndSortDeadlines, daysRemaining } from '../../src/utils/deadlineRadar.js';
import { parseHindiVoiceCommand } from '../../src/utils/voiceCommands.js';

test('cross-document consistency check compares Aadhaar vs PAN vs Marksheet accurately', () => {
  const aligned = buildCrossDocumentComparison([
    { docType: 'aadhaar', name: 'Ravi Kumar Sharma', dob: '12-05-1998', fatherName: 'Suresh Sharma', gender: 'Male' },
    { docType: 'pan', name: 'Ravi Sharma', dob: '12-05-1998', fatherName: 'Suresh Sharma' },
    { docType: 'passing_cert', name: 'Ravi Kumar Sharma', dob: '12-05-1998', fatherName: 'Suresh Sharma' },
  ]);
  assert.equal(aligned.hasMismatch, false);
  assert.equal(aligned.hasWarning, true); // Ravi Sharma vs Ravi Kumar Sharma

  const mismatch = crossCheckValuesAndTotals({
    extracted: { name: 'Ravi Sharma' },
    perEntryDocs: [
      { docType: 'aadhaar', name: 'Ravi Sharma', dob: '12-05-1998', fatherName: 'Mohan Sharma' },
      { docType: 'passing_cert', name: 'Ravi Sharma', dob: '15-08-1999', fatherName: 'Mohan Sharma' },
    ],
  });
  const dobCheck = mismatch.checks.find((c) => c.id === 'cross_dob');
  assert.ok(dobCheck);
  assert.equal(dobCheck.status, 'fail');
});

test('operator earnings ledger logs Cash/UPI jobs, summarizes daily/monthly totals, and exports CSV', () => {
  const now = new Date('2026-12-07T14:00:00Z').getTime();
  let list = [];
  list = addLedgerEntry(list, { service: 'Form Fill', amount: 120, mode: 'cash', note: 'SSC CGL', timestamp: now });
  list = addLedgerEntry(list, { service: 'PVC Print', amount: 50, mode: 'upi', note: 'Aadhaar', timestamp: now });
  list = addLedgerEntry(list, { service: 'Photo & Sign', amount: 30, mode: 'cash', timestamp: now - 86_400_000 * 2 });

  const sum = summarizeLedger(list, now);
  assert.equal(sum.todayTotal, 170);
  assert.equal(sum.todayCash, 120);
  assert.equal(sum.todayUpi, 50);
  assert.equal(sum.todayCount, 2);
  assert.equal(sum.monthTotal, 200);

  const csv = exportLedgerCsv(list);
  assert.match(csv, /Form Fill/);
  assert.match(csv, /UPI,50/);

  const afterDel = removeLedgerEntry(list, list[0].id);
  assert.equal(afterDel.length, 2);
});

test('deadline radar sorts nearest open deadlines first and moves closed dates after open ones', () => {
  const now = new Date('2026-12-07T10:00:00').getTime();
  assert.equal(daysRemaining('2026-12-10', now), 3);
  assert.ok(daysRemaining('2026-12-01', now) < 0);

  const sorted = combineAndSortDeadlines([
    { id: 'c1', title: 'Expired Exam', lastDate: '2026-12-01' },
    { id: 'c2', title: 'Soon Exam', lastDate: '2026-12-10' },
  ], now);
  assert.equal(sorted[0].id, 'c2');
  assert.equal(sorted[1].id, 'c1');
});

test('voice-first Hindi parser handles navigation, actions, and Hindi field dictation', () => {
  assert.deepEqual(parseHindiVoiceCommand('फोटो और साइन बनाओ').tool, 'photo');
  assert.deepEqual(parseHindiVoiceCommand('नोट से एक्सेल बनाओ').tool, 'note_excel');
  assert.equal(parseHindiVoiceCommand('कमाई का हिसाब खोलो').action, 'open_ledger');
  assert.equal(parseHindiVoiceCommand('परीक्षा की तारीख दिखाओ').action, 'open_radar');
  assert.equal(parseHindiVoiceCommand('फॉर्म भरें').action, 'fill_form');
  assert.deepEqual(parseHindiVoiceCommand('नाम राहुल शर्मा'), {
    kind: 'set_field',
    field: 'name',
    value: 'राहुल शर्मा',
    raw: 'नाम राहुल शर्मा',
  });
  assert.deepEqual(parseHindiVoiceCommand('मोबाइल नंबर 9876543210'), {
    kind: 'set_field',
    field: 'mobile',
    value: '9876543210',
    raw: 'मोबाइल नंबर 9876543210',
  });
});

test('NoteExcelTool and noteToTable default translation to English cleanly', () => {
  const toolSrc = readFileSync(join(process.cwd(), 'src/components/NoteExcelTool.jsx'), 'utf8');
  const noteSrc = readFileSync(join(process.cwd(), 'src/utils/noteToTable.js'), 'utf8');
  const drSrc = readFileSync(join(process.cwd(), 'src/utils/documentReader.js'), 'utf8');
  assert.match(toolSrc, /translateToEnglish:\s*true/);
  assert.match(noteSrc, /translateToEnglish\s*=\s*true/);
  assert.match(drSrc, /translateToEnglish\s*=\s*true/);
});
