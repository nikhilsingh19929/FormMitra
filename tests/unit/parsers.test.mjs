import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

const { parseAadhaarOcrText, verifyIcaoCheckDigit, mergeDocumentExtractions, splitPersonNameParts, extractColumnAddressFromWords, extractGenderFromText, runSinglePageOcrPass, extractAadhaarViaOcr } = await import('../../src/utils/aadhaarOcr.js');
const { lookupIndianPincode, restoreAddressAreaWithPincode } = await import('../../src/utils/indianPincode.js');
const { computeInverseHomography, prepareDocument, registerDocumentDetector, validateDetectedQuad } = await import('../../src/utils/docPrep.js');
const { confirmDisplayedFields } = await import('../../src/utils/documentReader.js');
const { resolveUnknownFormLabels } = await import('../../src/utils/nanoFieldMapper.js');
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

  const shortNoiseAboveDob = parseAadhaarOcrText([
    'Government of India',
    'J Re',
    'Date of Birth/DOB: 01/01/1959',
    'Male/ MALE',
    '6198 6343 3152',
  ].join('\n'));
  assert.equal(shortNoiseAboveDob.name, '');
  assert.equal(shortNoiseAboveDob.dob, '01-01-1959');
  assert.equal(shortNoiseAboveDob.gender, 'Male');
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

  // Back-only card where UIDAI header blurred out still recognizes Aadhaar via Address + pincode
  const backHeaderless = parseAadhaarOcrText([
    'Address:',
    'Room No.13, Shree Ganesh Sahyog Society, Rani Sati Marg,',
    'Malad East, DIST: Mumbai, Maharashtra - 400097',
  ].join('\n'));
  assert.equal(backHeaderless.docType, 'aadhaar');
  assert.equal(backHeaderless.pincode, '400097');
  assert.equal(backHeaderless.state, 'Maharashtra');
});

test('Offline Indian PIN lookup auto-populates missing State/District and repairs OCR district typos', () => {
  assert.deepEqual(lookupIndianPincode('400097'), { state: 'Maharashtra', district: 'Mumbai' });
  assert.deepEqual(lookupIndianPincode('110001'), { state: 'Delhi', district: 'New Delhi' });
  assert.deepEqual(lookupIndianPincode('560001'), { state: 'Karnataka', district: 'Bengaluru' });

  const repaired = parseAadhaarOcrText([
    'Unique Identification Authority of India',
    'Address:',
    'Room No.13, Shree Ganesh Sahyog Society, DIST: Mupae,',
    '& Maharashua - 400097',
  ].join('\n'));
  assert.equal(repaired.docType, 'aadhaar');
  assert.equal(repaired.pincode, '400097');
  assert.equal(repaired.district, 'Mumbai');
  assert.equal(repaired.state, 'Maharashtra');
  assert.ok(repaired.fullAddress.includes('Maharashtra - 400097'));
  assert.ok(!repaired.fullAddress.includes('Maharashua'));

  // Missing state/district text with only pincode still resolves offline State + District
  const pinOnly = parseAadhaarOcrText([
    'Unique Identification Authority of India',
    'Address:',
    '12 MG Road, 411001',
  ].join('\n'));
  assert.equal(pinOnly.pincode, '411001');
  assert.equal(pinOnly.state, 'Maharashtra');
  assert.equal(pinOnly.district, 'Pune');
});

test('prepareDocument kind routing: skips card/page detection on photo/signature/pdf-shrink and supports pluggable detector', () => {
  const mockCanvas = { width: 1000, height: 1400 };
  const photoRes = prepareDocument(mockCanvas, 'photo');
  assert.equal(photoRes.detector, 'bypass');
  assert.equal(photoRes.wasCropped, false);

  const pdfRes = prepareDocument(mockCanvas, 'pdf-shrink');
  assert.equal(pdfRes.detector, 'bypass');
  assert.equal(pdfRes.wasCropped, false);

  const customMock = {
    width: 1000,
    height: 1400,
  };
  let detectorCalledWith = null;
  registerDocumentDetector((src, kind) => {
    detectorCalledWith = { w: src.width, kind };
    return {
      detector: 'test-neural',
      confidence: 0.96,
      corners: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    };
  });
  const cardRes = prepareDocument(customMock, 'id-card');
  registerDocumentDetector(null);
  assert.deepEqual(detectorCalledWith, { w: 1000, kind: 'id-card' });
  assert.equal(cardRes.detector, 'test-neural');
  assert.equal(cardRes.confidence, 0.96);

  // Neural quad validation gates: reject low confidence, non-convex twists, & wrong aspect
  const goodCard = [
    { x: 0.06, y: 0.34 },
    { x: 0.94, y: 0.35 },
    { x: 0.93, y: 0.60 },
    { x: 0.05, y: 0.59 },
  ];
  assert.equal(validateDetectedQuad(goodCard, [0.92, 0.91, 0.93, 0.89], 461, 1024, 'id-card'), true);
  assert.equal(validateDetectedQuad(goodCard, [0.06, 0.89, 0.80, 0.91], 461, 1024, 'id-card'), false); // low corner peak
  assert.equal(validateDetectedQuad(goodCard, [0.9, 0.9, 0.9, 0.9], 461, 461, 'id-card'), false); // aspect 0.25 fails id-card range
  assert.equal(
    validateDetectedQuad(
      [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.9 },
        { x: 0.9, y: 0.1 },
        { x: 0.1, y: 0.9 },
      ],
      [0.95, 0.95, 0.95, 0.95],
      800,
      1200,
      'id-card'
    ),
    false
  ); // bowtie non-convex quad rejected

  // Invalid numeric coordinates (NaN / Infinity / out-of-range) must be rejected before warping
  assert.equal(validateDetectedQuad([{ x: NaN, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }], [0.95, 0.95, 0.95, 0.95], 800, 1200, 'id-card'), false);
  assert.equal(validateDetectedQuad([{ x: -0.2, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }], [0.95, 0.95, 0.95, 0.95], 800, 1200, 'id-card'), false);

  // Low-confidence detection (0.10 < 0.70) must NOT auto-warp inside prepareDocument()
  const lowConfMock = { width: 800, height: 1200 };
  const unwarped = prepareDocument(lowConfMock, 'id-card', {
    confidence: 0.10,
    corners: [
      { x: 0.1, y: 0.3 },
      { x: 0.9, y: 0.3 },
      { x: 0.9, y: 0.7 },
      { x: 0.1, y: 0.7 },
    ],
  });
  assert.equal(unwarped.wasCropped, false);
  assert.equal(unwarped.canvas, lowConfMock);
});

test('mergeDocumentExtractions flags identityConflict when mixing two different people', () => {
  const personA = parseAadhaarOcrText([
    'Government of India',
    'ALPHA TEST PERSON',
    'Date of Birth/DOB: 01/01/1980',
    'Male/ MALE',
    '1111 2222 3333',
  ].join('\n'));
  const personB = parseAadhaarOcrText([
    'Unique Identification Authority of India',
    'BETA USER',
    'Date of Birth/DOB: 05/05/1995',
    'Address: BETA PERSON ROAD, Mumbai, Maharashtra - 400097',
    '9999 8888 7777',
  ].join('\n'));
  const mixed = mergeDocumentExtractions([personA, personB]);
  assert.equal(mixed.identityConflict, true);
  assert.ok(mixed.conflictReasons.length >= 2);

  // Same applicant Front + Back with a 1-digit blurry OCR slip or Back VID line must NOT trigger a false conflict
  const sameFront = parseAadhaarOcrText('Government of India\nSitaram Shriram Singh\nDOB: 01/01/1959\nMale\n6198 6343 3152');
  const sameBackTypo = parseAadhaarOcrText('Unique Identification Authority of India\nAddress: Malad East Maharashtra - 400097\n6198 6348 3152\nVID: 9171 6898 9482');
  const samePerson = mergeDocumentExtractions([sameFront, sameBackTypo]);
  assert.equal(samePerson.identityConflict, false);

  const vidOnlyBack = parseAadhaarOcrText('Unique Identification Authority of India\nAddress: Malad East Maharashtra - 400097\nVID : 9171 6898 9482');
  assert.equal(vidOnlyBack.aadhaarNumber, '');
  assert.equal(mergeDocumentExtractions([sameFront, vidOnlyBack]).identityConflict, false);
});

test('App.jsx keeps original multi-page customerFiles for PdfShrinkTool (never substitutes single JPEG)', () => {
  const appCode = readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  assert.ok(appCode.includes('<PdfShrinkTool') && appCode.includes('customerFiles={customerFiles}'));
});

test('splitPersonNameParts splits First / Middle / Surname accurately for PAN portals & content.js supports nested Middle Name', () => {
  assert.deepEqual(splitPersonNameParts('Sitaram Shriram Singh'), {
    givenName: 'Sitaram',
    middleName: 'Shriram',
    surname: 'Singh',
  });
  assert.deepEqual(splitPersonNameParts('Asha Devi'), {
    givenName: 'Asha',
    middleName: '',
    surname: 'Devi',
  });
  assert.deepEqual(splitPersonNameParts('Govind'), {
    givenName: 'Govind',
    middleName: '',
    surname: '',
  });
  const contentCode = readFileSync(path.join(rootDir, 'extension/content.js'), 'utf8');
  assert.ok(contentCode.includes('d.middleName'));
  assert.ok(contentCode.includes('depth < 4'));
  assert.ok(contentCode.includes('isElementVisible'));
  assert.ok(contentCode.includes('splitIdentifiers'));
  assert.ok(contentCode.includes("d.dob.replace(/-/g, '/')"));
  assert.ok(contentCode.includes('${yyyy}-${mm}-${dd}'));
  assert.ok(!contentCode.includes('valueToFill = d.district || d.state'));
  assert.ok(contentCode.includes('_valueTracker'));

  // Identity conflict must block confirmDisplayedFields & filling
  const conflicted = confirmDisplayedFields({
    docType: 'aadhaar',
    identityConflict: true,
    name: 'ALPHA PERSON',
    fieldStatus: { name: 'check' },
  });
  assert.equal(conflicted.fieldStatus.name, 'check');

  // Unselected C/O must label as 'C/O', never 'fatherName' in AadhaarTool, & App must not split behind user's back
  const aadhaarToolCode = readFileSync(path.join(rootDir, 'src/components/AadhaarTool.jsx'), 'utf8');
  assert.ok(aadhaarToolCode.includes("coRole === 'father' ? t.useAsFather : 'C/O'"));
  assert.ok(aadhaarToolCode.includes('Boolean(data.identityConflict)'));
  const appCode = readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  assert.ok(!appCode.includes('splitPersonNameParts'));

  // Hindi Devanagari gender / signal detection
  const hinDoc = parseAadhaarOcrText('भारत सरकार\nराम कुमार\nजन्म तिथि 01/01/1990\nमहिला\nपता: मालद मुंबई महाराष्ट्र 400097');
  assert.equal(hinDoc.docType, 'aadhaar');
  assert.equal(hinDoc.gender, 'Female');
});

test('resolveUnknownFormLabels caches URL mappings locally & only sends empty labels to on-device Nano when available', async () => {
  const mem = {};
  const fakeStorage = {
    getItem: (k) => mem[k] || null,
    setItem: (k, v) => { mem[k] = v; },
  };
  let promptArg = '';
  let availOpts = null;
  let createOpts = null;
  const fakeNano = {
    availability: async (opts) => {
      availOpts = opts;
      return 'available';
    },
    create: async (opts) => {
      createOpts = opts;
      return {
        prompt: async (p) => {
          promptArg = p;
          return '{"applicant city or rpo": "district", "secret pin": "pincode", "bad key": "hacked"}';
        },
        destroy: () => {},
      };
    },
  };

  const first = await resolveUnknownFormLabels({
    pageKey: 'https://services1.passportindia.gov.in/forms/registration',
    unmatched: [{ label: 'applicant city or rpo' }],
    storage: fakeStorage,
    languageModelApi: fakeNano,
  });
  assert.deepEqual(availOpts?.expectedOutputs, [{ type: 'text', languages: ['en'] }]);
  assert.deepEqual(createOpts?.expectedOutputs, [{ type: 'text', languages: ['en'] }]);
  assert.equal(first['applicant city or rpo'], 'district');
  assert.equal(first['bad key'], undefined);
  assert.ok(promptArg.includes('applicant city or rpo'));

  // Repeat visit hits localStorage cache with ZERO AI calls
  let calledAgain = false;
  const second = await resolveUnknownFormLabels({
    pageKey: 'https://services1.passportindia.gov.in/forms/registration?utm=1',
    unmatched: [{ label: 'applicant city or rpo' }],
    storage: fakeStorage,
    languageModelApi: { availability: async () => { calledAgain = true; return 'available'; } },
  });
  assert.equal(calledAgain, false);
  assert.equal(second['applicant city or rpo'], 'district');
});

test('aggregateFrameResults merges multi-frame inspect/fill without empty iframe shadowing', async () => {
  const { aggregateFrameResults } = await import('../../src/utils/tabAutofill.js');
  const mergedInspect = aggregateFrameResults('FORMMITRA_INSPECT', [
    { ok: true, fields: [], unmatched: [], pageKey: '' },
    { ok: true, fields: [{ key: 'name', subKey: 'givenName', required: false }], unmatched: [], pageKey: 'https://onlineservices.proteantech.in/paam/endUserRegisterContact.html' },
  ]);
  assert.equal(mergedInspect.ok, true);
  assert.equal(mergedInspect.fields.length, 1);
  assert.equal(mergedInspect.fields[0].subKey, 'givenName');

  const mergedFill = aggregateFrameResults('FORMMITRA_FILL', [
    { ok: false, filledCount: 0, preservedCount: 0, canUndo: false, reason: 'no_matching_fields' },
    { ok: true, filledCount: 4, preservedCount: 0, canUndo: true },
  ]);
  assert.equal(mergedFill.ok, true);
  assert.equal(mergedFill.filledCount, 4);
  assert.equal(mergedFill.canUndo, true);
});

test('Whole-packet WhatsApp text hints, household Father+Applicant roles, schema-hashed caching, and portal detection work together', async () => {
  const {
    parseWhatsAppTextPacket,
    detectPortalWorkflow,
    computeFormSchemaHash,
    buildMissingDocsWhatsAppReply,
  } = await import('../../src/core/customerPacket.js');
  const { getCachedSiteFieldMap, saveCachedSiteFieldMap } = await import('../../src/utils/nanoFieldMapper.js');

  const hints = parseWhatsAppTextPacket('Bhaiya PAN bhar do\nMobile: +91 9876543210\nEmail: RAVI@EXAMPLE.COM\nFather Name: Suresh Verma\nOBC 12th passed Income: 1,20,000');
  assert.equal(hints.mobile, '9876543210');
  assert.equal(hints.email, 'ravi@example.com');
  assert.equal(hints.fatherName, 'Suresh Verma');
  assert.equal(hints.category, 'OBC');
  assert.equal(hints.qualification, '12th');
  assert.equal(hints.income, '120000');

  // Household packet: Student + Father docs should resolve cleanly when Father role is assigned (while default stays blocked)
  const docStudent = { entryId: 's1', docType: 'aadhaar', sourceType: 'qr', name: 'Ravi Verma', dob: '10-05-2004', aadhaarNumber: '222233334444' };
  const docFather = { entryId: 'f1', docType: 'aadhaar', sourceType: 'qr', name: 'Suresh Verma', dob: '12-08-1975', aadhaarNumber: '555566667777' };
  const blocked = mergeDocumentExtractions([docStudent, docFather]);
  assert.equal(blocked.identityConflict, true);

  const familyResolved = mergeDocumentExtractions([docStudent, docFather], { roleAssignments: { s1: 'applicant', f1: 'father' }, textHints: hints });
  assert.equal(familyResolved.identityConflict, false);
  assert.equal(familyResolved.name, 'Ravi Verma');
  assert.equal(familyResolved.fatherName, 'Suresh Verma');
  assert.equal(familyResolved.mobile, '9876543210');

  // Portal detection includes Ayushman PM-JAY and schema hash invalidates stale mappings
  const ayushman = detectPortalWorkflow('https://beneficiary.nha.gov.in/pmjay');
  assert.equal(ayushman.id, 'ayushman_pmjay');

  const hashV1 = computeFormSchemaHash('https://example.gov.in/form', [{ key: 'name' }, { key: 'dob' }]);
  const hashV2 = computeFormSchemaHash('https://example.gov.in/form', [{ key: 'name' }, { key: 'dob' }, { key: 'motherName' }]);
  assert.notEqual(hashV1, hashV2);

  const mem = {};
  const store = { getItem: (k) => mem[k] || null, setItem: (k, v) => { mem[k] = v; } };
  saveCachedSiteFieldMap('https://example.gov.in/form', { 'maiden/mother': 'motherName' }, store, hashV1);
  assert.equal(getCachedSiteFieldMap('https://example.gov.in/form', store, hashV1)['maiden/mother'], 'motherName');
  assert.equal(getCachedSiteFieldMap('https://example.gov.in/form', store, hashV2)['maiden/mother'], undefined);

  const reply = buildMissingDocsWhatsAppReply({ portalTitle: 'Protean PAN', missingLabels: ['Date of Birth'], facts: { name: 'Ravi Verma' }, lang: 'en' });
  assert.ok(reply.includes('Ravi Verma') && reply.includes('Protean PAN') && reply.includes('Date of Birth'));
});

test('extractColumnAddressFromWords isolates right-column English address from left-column Marathi, drops junk & restores 400097 Malad East', () => {
  const words = [
    // Left Marathi/Devanagari column + OCR look-alikes
    { text: 'पत्ता', confidence: 78, bbox: { x0: 80, y0: 250, x1: 120, y1: 275 } },
    { text: 'pres,', confidence: 32, bbox: { x0: 82, y0: 252, x1: 125, y1: 274 } },
    { text: '13,', confidence: 80, bbox: { x0: 130, y0: 250, x1: 160, y1: 275 } },
    { text: 'गणेश', confidence: 75, bbox: { x0: 170, y0: 250, x1: 220, y1: 275 } },
    { text: 'Fp', confidence: 28, bbox: { x0: 190, y0: 290, x1: 215, y1: 315 } },
    { text: '400097', confidence: 82, bbox: { x0: 180, y0: 340, x1: 250, y1: 365 } },

    // Right English Address column
    { text: 'Address:', confidence: 92, bbox: { x0: 480, y0: 245, x1: 565, y1: 272 } },
    { text: '13,', confidence: 94, bbox: { x0: 575, y0: 245, x1: 605, y1: 272 } },
    { text: 'Ganesh', confidence: 93, bbox: { x0: 612, y0: 245, x1: 685, y1: 272 } },
    { text: 'Sahayog', confidence: 91, bbox: { x0: 692, y0: 245, x1: 775, y1: 272 } },
    { text: 'Society,', confidence: 90, bbox: { x0: 480, y0: 282, x1: 555, y1: 309 } },
    { text: 'Gokuldham,', confidence: 89, bbox: { x0: 562, y0: 282, x1: 675, y1: 309 } },
    { text: 'Pimpari', confidence: 88, bbox: { x0: 682, y0: 282, x1: 755, y1: 309 } },
    { text: 'Pada,', confidence: 91, bbox: { x0: 480, y0: 320, x1: 535, y1: 347 } },
    { text: 'Mumbai,', confidence: 92, bbox: { x0: 542, y0: 320, x1: 625, y1: 347 } },
    { text: 'Malad', confidence: 91, bbox: { x0: 632, y0: 320, x1: 695, y1: 347 } },
    // Simulate "East" dropped by OCR to verify offline 400097 locality restoration!
    { text: 'Maharashtra,', confidence: 92, bbox: { x0: 480, y0: 358, x1: 615, y1: 385 } },
    { text: '400097', confidence: 95, bbox: { x0: 622, y0: 358, x1: 695, y1: 385 } },

    // Stamp & UIDAI footer below (must be ignored)
    { text: 'COLOUR', confidence: 75, bbox: { x0: 510, y0: 490, x1: 610, y1: 520 } },
    { text: 'XEROX', confidence: 75, bbox: { x0: 620, y0: 490, x1: 710, y1: 520 } },
    { text: '1947', confidence: 90, bbox: { x0: 150, y0: 610, x1: 200, y1: 635 } },
    { text: 'help@uidai.gov.in', confidence: 90, bbox: { x0: 320, y0: 610, x1: 480, y1: 635 } },
    { text: '560001', confidence: 88, bbox: { x0: 760, y0: 610, x1: 830, y1: 635 } },
  ];

  const extracted = extractColumnAddressFromWords(words, 1000);
  assert.ok(extracted);
  assert.equal(extracted.pincode, '400097');
  assert.equal(extracted.state, 'Maharashtra');
  assert.equal(extracted.district, 'Mumbai');
  assert.equal(
    extracted.address,
    '13, Ganesh Sahayog Society, Gokuldham, Pimpari Pada, Mumbai, Malad East, Maharashtra, 400097'
  );
  assert.ok(!extracted.address.includes('pres'));
  assert.ok(!extracted.address.includes('Fp'));
  assert.ok(!extracted.address.includes('XEROX'));
  assert.ok(!extracted.address.includes('560001'));

  assert.equal(
    restoreAddressAreaWithPincode('13, Ganesh Sahayog Society, Mumbai, Malad, Maharashtra, 400097', '400097'),
    '13, Ganesh Sahayog Society, Mumbai, Malad East, Maharashtra, 400097'
  );

  // Unlabeled handwritten note / letter without "Address:" anchors on 6-digit PIN & resolves state/district
  const handwritten = parseAadhaarOcrText('Flat 402, Shanti Niketan\nNear Station, Malad\n400097');
  assert.equal(handwritten.docType, 'unknown');
  assert.equal(handwritten.pincode, '400097');
  assert.equal(handwritten.district, 'Mumbai');
  assert.equal(handwritten.state, 'Maharashtra');
  assert.ok(handwritten.fullAddress.includes('Malad East'));
  assert.equal(handwritten.fieldStatus.fullAddress, 'check');
});

test('extractGenderFromText handles Marathi स्त्री, slash-attached ft/Female, glare typos, and Transgender', () => {
  assert.equal(extractGenderFromText('स्त्री / Female'), 'Female');
  assert.equal(extractGenderFromText('st/Female'), 'Female');
  assert.equal(extractGenderFromText('Femole'), 'Female');
  assert.equal(extractGenderFromText('पुरुष / Maie'), 'Male');
  assert.equal(extractGenderFromText('Gender: Transgender'), 'Transgender');
});

test('mergeDocumentExtractions preserves PAN + Aadhaar numbers, resolves Nisha over MISHA via Devanagari, and merges format cleanly', () => {
  const panDoc = parseAadhaarOcrText([
    'INCOME TAX DEPARTMENT',
    'Permanent Account Number',
    'ABCDE1234F',
    'MISHA SITARAM SINGH',
    'SITARAM SIRIRAM SINGH',
    '25/01/1986',
  ].join('\n'));
  assert.equal(panDoc.docType, 'pan');
  assert.equal(panDoc.panNumber, 'ABCDE1234F');

  const aadhaarFront = parseAadhaarOcrText([
    'Government of India',
    'निशा सीताराम सिंह',
    'Nisha Sitaram Singh',
    'Year of Birth : 1986',
    'स्त्री / Female',
    '2162 3939 1515',
  ].join('\n'));
  assert.equal(aadhaarFront.docType, 'aadhaar');
  assert.equal(aadhaarFront.gender, 'Female');

  const aadhaarBack = parseAadhaarOcrText([
    'Unique Identification Authority of India',
    'Address: 13, Ganesh Sahayog Society, Gokuldham, Pimpari Pada, Mumbai, Malad East, Maharashtra, 400097',
  ].join('\n'));

  const merged = mergeDocumentExtractions([panDoc, aadhaarFront, aadhaarBack]);
  assert.equal(merged.docType, 'aadhaar');
  assert.equal(merged.format, 'PAN + Aadhaar (Merged)');
  assert.equal(merged.name, 'Nisha Sitaram Singh');
  assert.equal(merged.gender, 'Female');
  assert.equal(merged.aadhaarNumber, '2162 3939 1515');
  assert.equal(merged.panNumber, 'ABCDE1234F');
  assert.equal(merged.pincode, '400097');
});

test('parseAadhaarOcrText extracts Birth Certificate and Passing Certificate fields cleanly', () => {
  const birth = parseAadhaarOcrText([
    'BIRTH CERTIFICATE',
    'Registration No: BC-2024-8812',
    'Name of Child: Aarav Rahul Sharma',
    'Sex: Male',
    'Date of Birth: 14/08/2018',
    'Place of Birth: KEM Hospital, Mumbai',
    'Name of Father: Rahul Suresh Sharma',
    'Name of Mother: Priya Rahul Sharma',
    'Address: Flat 4, Malad East, Mumbai, Maharashtra 400097',
  ].join('\n'));
  assert.equal(birth.docType, 'birth_certificate');
  assert.equal(birth.name, 'Aarav Rahul Sharma');
  assert.equal(birth.gender, 'Male');
  assert.equal(birth.dob, '14-08-2018');
  assert.equal(birth.fatherName, 'Rahul Suresh Sharma');
  assert.equal(birth.motherName, 'Priya Rahul Sharma');
  assert.equal(birth.registrationNumber, 'BC-2024-8812');
  assert.equal(birth.placeOfBirth, 'KEM Hospital, Mumbai');

  const passing = parseAadhaarOcrText([
    'MAHARASHTRA STATE BOARD OF SECONDARY AND HIGHER SECONDARY EDUCATION',
    'SECONDARY SCHOOL CERTIFICATE EXAMINATION - STATEMENT OF MARKS',
    'Candidate Name: Nisha Sitaram Singh',
    "Mother's Name: Sunita",
    'Seat No: A123456',
    'Month & Year of Exam: March 2002',
    'Percentage: 78.40%',
  ].join('\n'));
  assert.equal(passing.docType, 'passing_certificate');
  assert.equal(passing.qualification, '10th');
  assert.equal(passing.name, 'Nisha Sitaram Singh');
  assert.equal(passing.motherName, 'Sunita');
  assert.equal(passing.seatNumber, 'A123456');
  assert.equal(passing.passingYear, '2002');
  assert.equal(passing.percentage, '78.40%');
});

test('P1-1, P1-2, P1-3, P2-8, Audit: App.jsx wiring and single-doc identityConflict preservation', () => {
  // Single-doc identityConflict must survive mergeDocumentExtractions (with and without textHints)
  const singleConflict = mergeDocumentExtractions([
    {
      docType: 'unknown',
      sourceType: 'vision',
      name: 'PERSON A',
      identityConflict: true,
      conflictReasons: ['Two cards from different people'],
      fieldStatus: { name: 'verified' },
    },
  ]);
  assert.equal(singleConflict.identityConflict, true);
  assert.deepEqual(singleConflict.conflictReasons, ['Two cards from different people']);
  assert.equal(singleConflict.fieldStatus.name, 'check');

  const singleConflictWithHints = mergeDocumentExtractions(
    [
      {
        docType: 'unknown',
        sourceType: 'vision',
        name: 'PERSON A',
        identityConflict: true,
        conflictReasons: ['Conflicting IDs in single upload'],
        fieldStatus: { name: 'check' },
      },
    ],
    { textHints: { mobile: '9876543210' } }
  );
  assert.equal(singleConflictWithHints.identityConflict, true);
  assert.equal(singleConflictWithHints.mobile, '9876543210');

  const appCode = readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  // P1-1: handleRemoveFile cancels active extraction cleanly
  const removeFn = appCode.slice(appCode.indexOf('const handleRemoveFile'), appCode.indexOf('const handleClearAll'));
  assert.ok(removeFn.includes('visionAbortRef.current?.abort()'));
  assert.ok(removeFn.includes('jobIdRef.current += 1'));
  assert.ok(removeFn.includes('setPwdPrompt(null)'));
  assert.ok(removeFn.includes('setRouteNotice(null)'));
  assert.ok(removeFn.includes('setPerEntryDocs([])'));

  // P1-2 & P2-4 & P2-8: unified per-entry loop passes forceFresh, timeoutMs, entryId cacheKey, and merges
  assert.ok(appCode.includes('timeoutMs: 38_000'));
  assert.ok(appCode.includes('forceFresh'));
  assert.ok(appCode.includes('cacheKey: entry.id'));

  // P1-3 & Audit: handleTriggerFill refuses conflict with visible fillStatus and guards aadhaarNumber
  const fillFn = appCode.slice(appCode.indexOf('const handleTriggerFill'), appCode.indexOf('const handleUndoFill'));
  assert.ok(fillFn.includes('if (d.identityConflict)'));
  assert.ok(fillFn.includes('fillStatus:'));
  assert.ok(fillFn.includes("aadhaarNumber: pickSafe('aadhaarNumber', d.aadhaarNumber)"));
});

test('runSinglePageOcrPass + extractAadhaarViaOcr reuse single OCR pass without calling worker.recognize twice', async () => {
  let recognizeCalls = 0;
  const fakeWorker = {
    recognize: async () => {
      recognizeCalls++;
      return {
        data: {
          text: 'INCOME TAX DEPARTMENT\nPermanent Account Number\nABCDE1234F\nSAMPLE PERSON\nSAMPLE FATHER\n01/01/1990',
          blocks: [{
            paragraphs: [{
              lines: [
                { text: 'INCOME TAX DEPARTMENT', confidence: 90, words: [{ text: 'INCOME', confidence: 90, bbox: { x0: 10, y0: 10, x1: 90, y1: 30 } }] },
                { text: 'ABCDE1234F', confidence: 92, words: [{ text: 'ABCDE1234F', confidence: 92, bbox: { x0: 10, y0: 40, x1: 140, y1: 60 } }] },
                { text: 'SAMPLE PERSON', confidence: 88, words: [{ text: 'SAMPLE', confidence: 88, bbox: { x0: 10, y0: 70, x1: 80, y1: 90 } }] },
              ],
            }],
          }],
        },
      };
    },
  };
  const fakeCanvas = { width: 800, height: 500 };
  const ocrOnce = await runSinglePageOcrPass([fakeCanvas], null, () => false, { worker: fakeWorker });
  assert.equal(recognizeCalls, 1);
  assert.equal(ocrOnce.avgConfidence, 90);

  const idExtracted = await extractAadhaarViaOcr([fakeCanvas], null, () => false, { worker: fakeWorker, precomputedOcr: ocrOnce });
  assert.equal(recognizeCalls, 1); // ZERO extra OCR passes!
  assert.equal(idExtracted.docType, 'pan');
  assert.equal(idExtracted.panNumber, 'ABCDE1234F');

  // Verify App.jsx integrates classifyDocument, routeWithConfidenceGate, detectedKindInfo, mixedBatchInfo, and precomputedByEntryId
  const appCode = readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  assert.ok(appCode.includes('routeWithConfidenceGate'));
  assert.ok(appCode.includes('runSinglePageOcrPass'));
  assert.ok(appCode.includes('classificationCacheRef'));
  assert.ok(appCode.includes('detectedKindInfo'));
  assert.ok(appCode.includes('mixedBatchInfo'));
  assert.ok(appCode.includes('precomputedByEntryId={precomputedNoteByEntry}'));
});
