import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Mock minimal browser globals needed by tesseract import at module evaluation if any
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

const { parseAadhaarOcrText, verifyIcaoCheckDigit } = await import('../../src/utils/aadhaarOcr.js');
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

test('PAN Card classic layout (matching real photo GEETADEVI) extracts Holder vs Father separately', () => {
  const ocrText = `
    आयकर विभाग भारत सरकार
    INCOME TAX DEPARTMENT GOVT. OF INDIA
    GEETADEVI SITARAM SINGH
    VIRENDRA PRATAP KALOO SINGH
    10/01/1964
    Permanent Account Number
    BOCPS7137B
    Signature
  `;
  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'pan');
  assert.equal(res.name, 'GEETADEVI SITARAM SINGH');
  assert.equal(res.fatherName, 'VIRENDRA PRATAP KALOO SINGH');
  assert.equal(res.dob, '10-01-1964');
  assert.equal(res.panNumber, 'BOCPS7137B');
  assert.equal(res.gender, '');
  assert.equal(res.pincode, '');
  assert.equal(res.fullAddress, '');
});

test('PAN Card noisy OCR digit/letter confusion normalizes & flags panNumber as check', () => {
  const ocrText = `
    INCOME TAX DEPARTMENT
    GOVT. OF INDIA
    ROHIT RAMESH SHARMA
    RAMESH KUMAR SHARMA
    15/08/1995
    Permanent Account Number
    B0CPS7137B
  `;
  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'pan');
  assert.equal(res.panNumber, 'BOCPS7137B');
  assert.equal(res.fieldStatus.panNumber, 'check');
  assert.equal(res.name, 'ROHIT RAMESH SHARMA');
  assert.equal(res.fatherName, 'RAMESH KUMAR SHARMA');
});

test('Garbled unrecognized text ("Smaeer Bm gy Ta") NEVER defaults to Aadhaar with green check', () => {
  const garbled = `
    Smaeer Bm gy Ta
    xqz plk 88
  `;
  const autoRes = parseAadhaarOcrText(garbled);
  assert.equal(autoRes.docType, 'unknown');
  assert.equal(autoRes.name, '');

  const forcedRes = parseAadhaarOcrText(garbled, {
    forceDocType: 'aadhaar',
    ocrLines: [{ text: 'Smaeer Bm gy Ta', confidence: 48 }],
  });
  assert.equal(forcedRes.docType, 'aadhaar');
  assert.equal(forcedRes.fieldStatus.name, 'check');
});

test('Low OCR confidence (<72%) marks clean-looking name as check, never verified', () => {
  const res = parseAadhaarOcrText(
    'INCOME TAX DEPARTMENT\nGEETADEVI SITARAM SINGH\nVIRENDRA PRATAP KALOO SINGH\n10/01/1964\nBOCPS7137B',
    {
      ocrLines: [
        { text: 'GEETADEVI SITARAM SINGH', confidence: 58 },
        { text: 'VIRENDRA PRATAP KALOO SINGH', confidence: 86 },
        { text: '10/01/1964', confidence: 89 },
        { text: 'BOCPS7137B', confidence: 92 },
      ],
    }
  );
  assert.equal(res.docType, 'pan');
  assert.equal(res.fieldStatus.name, 'check');
  assert.equal(res.fieldStatus.fatherName, 'verified');
  assert.equal(res.fieldStatus.panNumber, 'verified');
});

test('Hologram trailing "I" strips cleanly and single low-confidence word ("KALC") flags check', () => {
  const res = parseAadhaarOcrText(
    'INCOME TAX DEPARTMENT\nGEETADEVI SITARAM SINGH I\nVIRENDRA PRATAP KALC\n10/01/1964\nBOCPS7137B',
    {
      ocrLines: [
        {
          text: 'GEETADEVI SITARAM SINGH I',
          confidence: 88,
          words: [
            { text: 'GEETADEVI', confidence: 91 },
            { text: 'SITARAM', confidence: 90 },
            { text: 'SINGH', confidence: 89 },
            { text: 'I', confidence: 40 },
          ],
        },
        {
          text: 'VIRENDRA PRATAP KALC',
          confidence: 82, // High line average!
          words: [
            { text: 'VIRENDRA', confidence: 94 },
            { text: 'PRATAP', confidence: 92 },
            { text: 'KALC', confidence: 46 }, // Glare-clipped low-confidence word!
          ],
        },
        { text: '10/01/1964', confidence: 91, words: [] },
        { text: 'BOCPS7137B', confidence: 94, words: [] },
      ],
    }
  );
  assert.equal(res.docType, 'pan');
  assert.equal(res.name, 'GEETADEVI SITARAM SINGH');
  assert.equal(res.fieldStatus.name, 'verified');
  assert.equal(res.fieldStatus.fatherName, 'check');
});

test('PAN 11-char doubled terminal glyph ("BOCPS71378B") repairs to BOCPS7137B with check status', () => {
  const res = parseAadhaarOcrText(
    'INCOME TAX DEPARTMENT\nGEETADEVI SITARAM SINGH\nVIRENDRA PRATAP KALOO SINGH\n10/01/1964\nPermanent Account Number\nBOCPS71378B'
  );
  assert.equal(res.docType, 'pan');
  assert.equal(res.panNumber, 'BOCPS7137B');
  assert.equal(res.fieldStatus.panNumber, 'check');
});

test('PAN Card 2.0 labeled layout extracts explicitly', () => {
  const ocrText = `
    INCOME TAX DEPARTMENT
    GOVT. OF INDIA
    Permanent Account Number Card
    ABCDE1234F
    Name
    PRIYA SHARMA
    Father's Name
    ANIL SHARMA
    Date of Birth
    04/11/1998
  `;
  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'pan');
  assert.equal(res.panNumber, 'ABCDE1234F');
  assert.equal(res.name, 'PRIYA SHARMA');
  assert.equal(res.fatherName, 'ANIL SHARMA');
  assert.equal(res.dob, '04-11-1998');
});

test('Passport TD3 2-line MRZ parses & validates ICAO check digits + Back Page fields', () => {
  const passRaw = 'Z4567890<';
  const passChk = calcIcaoDigit(passRaw);
  const dobRaw = '920714';
  const dobChk = calcIcaoDigit(dobRaw);
  const expRaw = '320810';
  const expChk = calcIcaoDigit(expRaw);

  const mrz1 = 'P<INDSINGH<<RAVI<KUMAR<<<<<<<<<<<<<<<<<<<<<<<';
  const mrz2 = `${passRaw}${passChk}IND${dobRaw}${dobChk}M${expRaw}${expChk}<<<<<<<<<<<<<<00`;

  const ocrText = `
    REPUBLIC OF INDIA
    PASSPORT
    ${mrz1}
    ${mrz2}
    Name of Father/Legal Guardian
    SURESH SINGH
    Name of Mother
    SUNITA DEVI
    Address
    FLAT 12, SHANTI NAGAR
    PUNE, MAHARASHTRA 411001
  `;

  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'passport');
  assert.equal(res.mrzVerified, true);
  assert.equal(res.passportNumber, 'Z4567890');
  assert.equal(res.surname, 'SINGH');
  assert.equal(res.givenName, 'RAVI KUMAR');
  assert.equal(res.name, 'RAVI KUMAR SINGH');
  assert.equal(res.dob, '14-07-1992');
  assert.equal(res.gender, 'Male');
  assert.equal(res.passportExpiry, '10-08-2032');
  assert.equal(res.nationality, 'IND');
  assert.equal(res.fatherName, 'SURESH SINGH');
  assert.equal(res.motherName, 'SUNITA DEVI');
  assert.equal(res.pincode, '411001');
  assert.equal(res.state, 'Maharashtra');
});

test('Passport MRZ check digit flags optical glare error instead of trusting wrong number', () => {
  const mrz1 = 'P<INDVERMA<<ANITA<<<<<<<<<<<<<<<<<<<<<<<<<<<';
  // Deliberately wrong check digit '9' after passport no
  const mrz2 = 'P1234567<9IND9501011F3001012<<<<<<<<<<<<<<<0';
  const res = parseAadhaarOcrText(`${mrz1}\n${mrz2}`);
  assert.equal(res.docType, 'passport');
  assert.equal(res.mrzVerified, false);
  assert.equal(verifyIcaoCheckDigit('P1234567<', '9'), false);
});

test('Aadhaar OCR parses address, DOB, gender, C/O, pincode cleanly', () => {
  const ocrText = `
    Government of India
    RAVI KUMAR SHARMA
    DOB: 15/08/1995
    MALE
    1234 5678 9012
    Address:
    S/O: SURESH SHARMA, 42 MG ROAD
    PUNE, Maharashtra - 411001
  `;
  const res = parseAadhaarOcrText(ocrText);
  assert.equal(res.docType, 'aadhaar');
  assert.equal(res.name, 'RAVI KUMAR SHARMA');
  assert.equal(res.dob, '15-08-1995');
  assert.equal(res.gender, 'Male');
  assert.equal(res.careOf, 'SURESH SHARMA');
  assert.equal(res.pincode, '411001');
  assert.equal(res.state, 'Maharashtra');
});

test('i18n completeness: all EN keys exist in HI without undefined or banned pricing', () => {
  const enKeys = Object.keys(STRINGS.en);
  for (const key of enKeys) {
    assert.ok(typeof STRINGS.hi[key] === 'string' && STRINGS.hi[key].trim().length > 0, `Missing HI translation for key: ${key}`);
    assert.ok(!STRINGS.hi[key].includes('₹299'), `Banned pricing found in HI key ${key}`);
    assert.ok(!STRINGS.en[key].includes('₹299'), `Banned pricing found in EN key ${key}`);
  }
  assert.notEqual(STRINGS.hi.clearMobile, 'नया');
  const proCode = readFileSync(path.join(rootDir, 'src/components/ProModal.jsx'), 'utf8');
  assert.ok(!proCode.includes('299'), 'Old ₹299 pricing must not exist in ProModal');
  assert.ok(proCode.includes('99'), 'Launch ₹99/month pricing must exist in ProModal');
});
