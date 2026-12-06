/**
 * 100% synthetic test fixtures (zero real customer PII, real phone numbers, or real IDs).
 */

export const SYNTHETIC_HINDI_ESTIMATE_NOTE = {
  title: 'Sample Hardware Store',
  subtitle: 'Kacha Estimate',
  customerName: 'Demo Customer A',
  date: '2026-03-14',
  phone: '9000000001',
  docType: 'quotation',
  rows: [
    { page: 1, section: 'Sanitary', item: 'PVC Pipe 4 inch', unit: 'pcs', qty: 10, rate: 250, amount: 2500 },
    { page: 1, section: 'Sanitary', item: 'Elbow Joint', unit: 'pcs', qty: 20, rate: 45, amount: 900 },
    { page: 2, section: 'Electrical', item: 'LED Bulb 12W', unit: 'pcs', qty: 15, rate: 120, amount: 1800 },
    { page: 2, section: 'Electrical', item: 'Copper Wire 1.5mm', unit: 'coil', qty: 2, rate: 1450, amount: 2900 },
  ],
  sectionTotals: [
    { section: 'Sanitary', total: 3400 },
    { section: 'Electrical', total: 4700 },
  ],
  grandTotal: 8100,
};

export const SYNTHETIC_ESTIMATE_MISMATCH = {
  title: 'Sample Hardware Store',
  docType: 'quotation',
  rows: [
    { page: 1, item: 'Cement Bag', unit: 'bag', qty: 5, rate: 400, amount: 2200 }, // 5*400=2000, written 2200
    { page: 1, item: 'Steel Rod 10mm', unit: 'pcs', qty: 4, rate: 550, amount: 2200 },
  ],
  grandTotal: 4200,
};

export const SYNTHETIC_ESTIMATE_INCOMPLETE = {
  title: 'Sample Hardware Store',
  docType: 'quotation',
  pageReports: [
    { page: 1, pageNum: 1, rowCount: 2, quality: 'ok' },
    { page: 2, pageNum: 2, rowCount: 0, quality: 'rejected', unreadable: true },
  ],
  rows: [
    { page: 1, item: 'Timber Plank', unit: 'pcs', qty: 8, rate: 300, amount: 2400 },
    { page: 1, item: 'Wood Polish', unit: 'ltr', qty: null, rate: 450, amount: null },
  ],
  grandTotal: 5900, // diff caused by incomplete/missing rows, NOT arithmetic error
};

export const SYNTHETIC_GST_INVOICE = {
  kind: 'invoice',
  title: 'Alpha Traders Demo Pvt Ltd',
  date: '2026-04-01',
  customerName: 'Beta Retail Sample',
  gstin: '00AABCS1234F1Z5',
  rows: [
    { page: 1, item: 'Printer Paper A4 Ream', unit: 'box', qty: 4, rate: 250, amount: 1000 },
    { page: 1, item: 'Black Ink Bottle', unit: 'pcs', qty: 2, rate: 350, amount: 700 },
  ],
  subtotal: 1700,
  tax: 306,
  discount: 0,
  grandTotal: 2006,
};

export const SYNTHETIC_LETTER_NOC = {
  kind: 'letter',
  title: 'NO OBJECTION CERTIFICATE',
  date: '2026-02-10',
  docBlocks: [
    { type: 'heading', level: 1, text: 'NO OBJECTION CERTIFICATE' },
    { type: 'paragraph', text: 'To, The Municipal Officer, Sample Nagar' },
    { type: 'paragraph', text: 'Subject: Permission request for temporary stall setup.' },
    { type: 'paragraph', text: 'I, Demo Applicant B, hereby state that we have no objection to the inspection schedule.' },
    { type: 'list_item', text: 'Copy of local shop registration attached' },
    { type: 'list_item', text: 'Site sketch approved by ward supervisor' },
    { type: 'paragraph', text: 'Yours faithfully, Demo Signatory' },
  ],
  rows: [],
};

export const SYNTHETIC_MARKSHEET = {
  kind: 'marksheet',
  title: 'SAMPLE BOARD OF SECONDARY EXAMINATION',
  subtitle: 'Statement of Marks 2026',
  studentName: 'Demo Student C',
  rollNo: 'R-2026-0042',
  date: '2026-05-18',
  subjects: [
    { code: '101', subject: 'Mathematics', maxMarks: 100, obtainedMarks: 88, grade: 'A1' },
    { code: '102', subject: 'Science', maxMarks: 100, obtainedMarks: 82, grade: 'A2' },
    { code: '103', subject: 'English', maxMarks: 100, obtainedMarks: 79, grade: 'B1' },
    { code: '104', subject: 'Hindi', maxMarks: 100, obtainedMarks: 91, grade: 'A1' },
  ],
  totalMaxMarks: 400,
  totalObtainedMarks: 340,
  percentage: 85,
  result: 'PASS',
};

export const SYNTHETIC_ID_AADHAAR = {
  kind: 'aadhaar',
  confidence: 0.94,
  document: {
    docType: 'aadhaar',
    name: 'Demo Resident D',
    dob: '01/01/1995',
    gender: 'Male',
    aadhaarNumber: '000011112222',
    panNumber: '',
    vid: '',
    fatherOrHusbandName: 'Demo Guardian E',
    address: '123 Sample Colony, Example District, State 110001',
    pincode: '110001',
    identityConflict: false,
    issues: [],
  },
};

export const SYNTHETIC_V2_NOTE_RESPONSE = {
  schemaVersion: 2,
  kind: 'estimate',
  language: 'mixed',
  title: 'Sample Hardware Store',
  subtitle: 'Kacha Estimate',
  date: '2026-03-14',
  party: { name: 'Demo Customer A', phone: '9000000001', address: null },
  sections: [
    {
      name: 'Sanitary',
      page: 1,
      statedSubtotal: 3400,
      items: [
        {
          page: 1,
          itemOriginal: 'पीवीसी पाइप 4 इंच',
          itemNormalized: 'PVC Pipe 4 inch',
          unit: 'pcs',
          qty: 10,
          rate: 250,
          writtenAmount: 2500,
          struckThrough: false,
          bbox: [0.1, 0.2, 0.9, 0.26],
        },
        {
          page: 1,
          itemOriginal: 'Elbow Joint',
          itemNormalized: 'Elbow Joint',
          unit: 'pcs',
          qty: 20,
          rate: 45,
          writtenAmount: 900,
          struckThrough: false,
          bbox: [0.1, 0.27, 0.9, 0.33],
        },
      ],
    },
  ],
  blocks: [
    { type: 'heading', level: 1, page: 1, textOriginal: 'Sample Hardware Store', textNormalized: 'Sample Hardware Store' },
    { type: 'meta', page: 1, key: 'date', textOriginal: '14/03/2026', textNormalized: '2026-03-14' },
    { type: 'table_row', page: 1, section: 'Sanitary', textOriginal: 'पीवीसी पाइप 4 इंच 10 x 250 = 2500', textNormalized: 'PVC Pipe 4 inch | pcs | 10 | 250 | 2500' },
  ],
  totals: {
    statedSubtotal: 3400,
    discount: null,
    tax: null,
    statedGrandTotal: 3400,
  },
  issues: [],
};
