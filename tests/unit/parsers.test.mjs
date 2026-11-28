import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

const { parseAadhaarOcrText, verifyIcaoCheckDigit, mergeDocumentExtractions } = await import('../../src/utils/aadhaarOcr.js');
const { computeInverseHomography } = await import('../../src/utils/docPrep.js');
const { EXAM_PRESETS, patchJpegDpi } = await import('../../src/utils/imageProcessor.js');
const { STRINGS } = await import('../../src/i18n/strings.js');

function calcIcaoDigit(str) {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const v = ch === '<' ? 0 : /\d/.test(ch) ? ch.charCodeAt(0) - 48 : ch.charCodeAt(0) - 55;
    sum += v * weights[i % 3];
  }
  return String(sum % 10);
}

test('Homography exact inverse mapping maps angled card quad cleanly back to src corners', () => {
  const srcPts = [
    { x: 120, y: 310 },
    { x: 890, y: 280 },
    { x: 920, y: 780 },
    { x: 95, y: 805 },
  ];
  const W = 1000, H = 630;
  const Hinv = computeInverseHomography(srcPts, W, H);
  assert.ok(Hinv, 'Homography matrix must solve cleanly');

  const project = (dx, dy) => {
    const denom = Hinv[6] * dx + Hinv[7] * dy + 1;
    return {
      x: (Hinv[0] * dx + Hinv[1] * dy + Hinv[2]) / denom,
      y: (Hinv[3] * dx + Hinv[4] * dy + Hinv[5]) / denom,
    };
  };
  const dstCorners = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];
  for (let i = 0; i < 4; i++) {
    const p = project(dstCorners[i].x, dstCorners[i].y);
    assert.ok(Math.abs(p.x - srcPts[i].x) < 0.01);
    assert.ok(Math.abs(p.y - srcPts[i].y) < 0.01);
  }
});

test('JPEG JFIF binary DPI patcher sets 300 DPI & 200 DPI accurately', async () => {
  // Minimal valid JFIF header + dummy body
  const raw = new Uint8Array(24);
  raw[0] = 0xff; raw[1] = 0xd8; raw[2] = 0xff; raw[3] = 0xe0;
  raw[6] = 0x4a; raw[7] = 0x46; raw[8] = 0x49; raw[9] = 0x46; raw[10] = 0x00;
  const blob300 = await patchJpegDpi(new Blob([raw], { type: 'image/jpeg' }), 300);
  const out = new Uint8Array(await blob300.arrayBuffer());
  assert.equal(out[13], 1);
  assert.equal((out[14] << 8) | out[15], 300);
  assert.equal((out[16] << 8) | out[17], 300);

  const uti = EXAM_PRESETS.find((p) => p.id === 'pan_uti');
  assert.equal(uti.photo.width, 213);
  assert.equal(uti.photo.height, 213);
  assert.equal(uti.photo.dpi, 300);
  const nsdl = EXAM_PRESETS.find((p) => p.id === 'pan_nsdl');
  assert.equal(nsdl.photo.dpi, 200);
});

test('PAN Card classic layout separates Holder vs Father and defaults OCR fields to check', () => {
  const ocrText = `
    INCOME TAX DEPARTMENT GOVT. OF INDIA
    GEETADEVI SITARAM SINGH
    VIRENDRA PRATAP KALOO SINGH
    10/01/1964
    Permanent Account Number
    BOCPS7137B
  `;
  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'pan');
  assert.equal(res.name, 'GEETADEVI SITARAM SINGH');
  assert.equal(res.fatherName, 'VIRENDRA PRATAP KALOO SINGH');
  assert.equal(res.dob, '10-01-1964');
  assert.equal(res.panNumber, 'BOCPS7137B');
  // Raw camera OCR never auto-verifies human names/dates until operator confirms
  assert.equal(res.fieldStatus.name, 'check');
  assert.equal(res.fieldStatus.fatherName, 'check');
  assert.equal(res.fieldStatus.dob, 'check');
});

test('Strict C/O regex regression: "Scan QR Code" MUST NEVER extract careOf="de"', () => {
  const txt = `
    Government of India
    Scan QR Code
    6198 6343 3152
    Male/ MALE
    Pincode 400097
  `;
  const res = parseAadhaarOcrText(txt);
  assert.equal(res.docType, 'aadhaar');
  assert.equal(res.careOf, '');
  assert.equal(res.name, ''); // Missing DOB must not randomly pick unrelated lines!
});

test('Aadhaar back QR-checkerboard words ("SLO UF SONI", "Na Xx or ge gd", "Maharastura") cleaned & blurry source flagged', () => {
  const txt = `
    Unique Identification Authority of India
    y Address:
    Room No.13, Shree Ganesh . Rami SLO UF SONI Soaps E
    Nt TE Mit i To PT, TAR se
    Maharastura - 400097 Na Xx or ge gd
    6198 6343 3152
  `;
  const ocrLines = [
    { text: 'y Address:', confidence: 21, imgWidth: 1500, words: [{ text: 'y', confidence: 10, bbox: { x0: 40 } }, { text: 'Address:', confidence: 40, bbox: { x0: 60 } }] },
    {
      text: 'Room No.13, Shree Ganesh . Rami SLO UF SONI Soaps E',
      confidence: 49,
      imgWidth: 1500,
      words: [
        { text: 'Room', confidence: 85, bbox: { x0: 60 } },
        { text: 'No.13,', confidence: 82, bbox: { x0: 140 } },
        { text: 'Shree', confidence: 78, bbox: { x0: 220 } },
        { text: 'Ganesh', confidence: 80, bbox: { x0: 310 } },
        { text: 'SLO', confidence: 35, bbox: { x0: 950 } },
        { text: 'UF', confidence: 32, bbox: { x0: 1030 } },
        { text: 'SONI', confidence: 38, bbox: { x0: 1120 } },
      ],
    },
    { text: 'Nt TE Mit i To PT, TAR se', confidence: 27, imgWidth: 1500, words: [] },
    {
      text: 'Maharastura - 400097 Na Xx or ge gd',
      confidence: 45,
      imgWidth: 1500,
      words: [
        { text: 'Maharastura', confidence: 66, bbox: { x0: 60 } },
        { text: '-', confidence: 65, bbox: { x0: 230 } },
        { text: '400097', confidence: 80, bbox: { x0: 260 } },
        { text: 'Na', confidence: 22, bbox: { x0: 960 } },
        { text: 'Xx', confidence: 18, bbox: { x0: 1020 } },
      ],
    },
  ];
  const res = parseAadhaarOcrText(txt, { ocrLines, srcCardWidth: 424 });
  assert.equal(res.docType, 'aadhaar');
  assert.equal(res.state, 'Maharashtra');
  assert.equal(res.pincode, '400097');
  assert.equal(res.lowQualityWarning, true);
  assert.ok(!res.fullAddress.includes('SLO UF SONI'), `QR noise leaked: ${res.fullAddress}`);
  assert.ok(!res.fullAddress.includes('Na Xx'), `Post-pincode QR noise leaked: ${res.fullAddress}`);
  assert.ok(!res.fullAddress.includes('Nt TE Mit'), `Unreadable line leaked: ${res.fullAddress}`);
});

test('Aadhaar back dedicated left-column addressStrip cleanly replaces QR-corrupted fullAddress', () => {
  const mixedText = 'Unique Identification Authority of India\nAddress:\nSAT MARG A IEE BREE\n6198 6343 3152';
  const stripText = 'Address:\nRoom No.13, Shree Ganesh Sahyog Society, Rani\nSati Marg, Malad East, DIST: Mumbai,\nMaharashtra - 400097';
  const res = parseAadhaarOcrText(mixedText, { addressStripText: stripText });
  assert.equal(res.docType, 'aadhaar');
  assert.equal(res.district, 'Mumbai');
  assert.equal(res.state, 'Maharashtra');
  assert.equal(res.pincode, '400097');
  assert.ok(res.fullAddress.includes('Shree Ganesh Sahyog Society'));
  assert.ok(!res.fullAddress.includes('IEE BREE'));
});

test('Blanket texture ("EE EE EEEEEIEIRE") never becomes verified name', () => {
  const txt = `
    Government of India
    EE EE EEEEEIEIRE
    Address: Room No 13 Malad East Mumbai Maharashtra 400097
  `;
  const res = parseAadhaarOcrText(txt);
  assert.equal(res.name, '');

  const garbled = parseAadhaarOcrText('Smaeer Bm gy Ta\nxqz plk');
  assert.equal(garbled.docType, 'unknown');
  assert.equal(garbled.name, '');
});

test('Hologram trailing "I" strips cleanly and 11-char PAN BOCPS71378B repairs to BOCPS7137B', () => {
  const res = parseAadhaarOcrText(
    'INCOME TAX DEPARTMENT\nGEETADEVI SITARAM SINGH I\nVIRENDRA PRATAP KALOO SINGH\n10/01/1964\nPermanent Account Number\nBOCPS71378B'
  );
  assert.equal(res.docType, 'pan');
  assert.equal(res.name, 'GEETADEVI SITARAM SINGH');
  assert.equal(res.panNumber, 'BOCPS7137B');
  assert.equal(res.fieldStatus.panNumber, 'check');
});

test('Passport TD3 2-line MRZ parses & validates ICAO check digits cleanly', () => {
  const passRaw = 'Z4567890<';
  const passChk = calcIcaoDigit(passRaw);
  const dobRaw = '920714';
  const dobChk = calcIcaoDigit(dobRaw);
  const expRaw = '320810';
  const expChk = calcIcaoDigit(expRaw);

  const mrz1 = 'P<INDSINGH<<RAVI<KUMAR<<<<<<<<<<<<<<<<<<<<<<<';
  const mrz2 = `${passRaw}${passChk}IND${dobRaw}${dobChk}M${expRaw}${expChk}<<<<<<<<<<<<<<00`;

  const res = parseAadhaarOcrText(`REPUBLIC OF INDIA\nPASSPORT\n${mrz1}\n${mrz2}`);
  assert.equal(res.docType, 'passport');
  assert.equal(res.mrzVerified, true);
  assert.equal(res.passportNumber, 'Z4567890');
  assert.equal(res.name, 'RAVI KUMAR SINGH');
  assert.equal(res.fieldStatus.passportNumber, 'verified');
  assert.equal(res.fieldStatus.name, 'verified');
  assert.equal(verifyIcaoCheckDigit('P1234567<', '9'), false);
});

test('i18n completeness: all EN keys exist in HI without undefined or banned pricing', () => {
  const enKeys = Object.keys(STRINGS.en);
  for (const key of enKeys) {
    assert.ok(typeof STRINGS.hi[key] === 'string' && STRINGS.hi[key].trim().length > 0, `Missing HI translation: ${key}`);
    assert.ok(!STRINGS.hi[key].includes('₹299'));
    assert.ok(!STRINGS.en[key].includes('₹299'));
  }
  assert.notEqual(STRINGS.hi.clearMobile, 'नया');
  const proCode = readFileSync(path.join(rootDir, 'src/components/ProModal.jsx'), 'utf8');
  assert.ok(!proCode.includes('299'));
  assert.ok(proCode.includes('99'));
});

test('addressStripText guard: preserves full-card state address over degraded strip fragment, prefers richer clean strip', () => {
  const fullText = [
    'Unique Identification Authority of India',
    'Address:',
    'Room No.13, Shree Ganesh Sahyog Society, Rani',
    'Sati Marg, Near Muncipal Water Tank, Pimpri Pada,',
    'Malad East, PO: Malad East, DIST: Mumbai,',
    'Maharashtra - 400097',
    '6198 6343 3152',
  ].join('\n');

  const degradedStrip = 'Address:\ngarni - 400097\n6198 6343 3152';
  const keptFull = parseAadhaarOcrText(fullText, { addressStripText: degradedStrip });
  assert.equal(keptFull.state, 'Maharashtra');
  assert.equal(keptFull.pincode, '400097');
  assert.ok(keptFull.fullAddress.includes('Shree Ganesh Sahyog Society'));

  const noisyFull = [
    'Unique Identification Authority of India',
    'Address:',
    'Room No.13, sat Marg Ne Ganesh',
    'Maharashtra - 400097',
  ].join('\n');
  const cleanStrip = [
    'Address:',
    'Room No.13, Shree Ganesh Sahyog Society, Rani Sati Marg,',
    'Near Municipal Water Tank, Malad East, Mumbai,',
    'Maharashtra - 400097',
  ].join('\n');
  const preferredClean = parseAadhaarOcrText(noisyFull, { addressStripText: cleanStrip });
  assert.ok(preferredClean.fullAddress.includes('Shree Ganesh Sahyog Society'));
  assert.equal(preferredClean.state, 'Maharashtra');
  assert.equal(preferredClean.pincode, '400097');
});

test('mergeDocumentExtractions cleanly merges Front+Back and Back+Front without dropping fields', () => {
  const frontDoc = parseAadhaarOcrText([
    'Government of India',
    'Sitaram Shriram Singh',
    'Date of Birth/DOB: 01/01/1959',
    'Male/ MALE',
    '6198 6343 3152',
  ].join('\n'));

  const backDoc = parseAadhaarOcrText([
    'Unique Identification Authority of India',
    'Address:',
    'Room No.13, Shree Ganesh Sahyog Society, Rani Sati Marg,',
    'Malad East, DIST: Mumbai, Maharashtra - 400097',
    '6198 6343 3152',
  ].join('\n'));

  for (const order of [[frontDoc, backDoc], [backDoc, frontDoc]]) {
    const merged = mergeDocumentExtractions(order);
    assert.equal(merged.docType, 'aadhaar');
    assert.equal(merged.name, 'Sitaram Shriram Singh');
    assert.equal(merged.dob, '01-01-1959');
    assert.equal(merged.gender, 'Male');
    assert.equal(merged.aadhaarNumber, '6198 6343 3152');
    assert.equal(merged.pincode, '400097');
    assert.equal(merged.state, 'Maharashtra');
    assert.equal(merged.district, 'Mumbai');
    assert.ok(merged.fullAddress.includes('Shree Ganesh Sahyog Society'));
  }
});
