// Existing interface wording, reused verbatim from BizMitraDesk, NoteExcelTool and HomeHub.
const COPY = {
  "Add Row": "पंक्ति जोड़ें",
  "Amount ₹": "राशि ₹",
  "Bank": "बैंक",
  "Business / Shop Name": "दुकान / व्यवसाय का नाम",
  "Business Dashboard": "बिज़नेस डैशबोर्ड",
  "Cash": "नकद",
  "Confirm & Save Entry": "पुष्टि करें और सहेजें",
  "Customer name": "ग्राहक का नाम",
  "Details": "विवरण",
  "Due": "बकाया",
  "GSTIN (optional)": "GSTIN (वैकल्पिक)",
  "Grand Total": "कुल योग",
  "Invoices": "इनवॉइस",
  "Main item / scope": "मुख्य कार्य / आइटम",
  "Make Invoice": "इनवॉइस बनाएं",
  "Note (optional)": "टिप्पणी",
  "Paid": "प्राप्त",
  "Payment Received": "भुगतान मिला",
  "Phone": "फ़ोन नंबर",
  "Quotations": "कोटेशन",
  "Record Advance / Payment": "अग्रिम / भुगतान दर्ज करें",
  "Save as Business Quotation": "बिज़नेस कोटेशन में सहेजें",
  "Total": "कुल",
  "UPI ID (for reminders)": "UPI ID",
  "Work / Quote title": "काम का शीर्षक",
  "Work Quotation": "कार्य कोटेशन"
};
export function businessCopy(key, lang = "en") {
  if (!Object.hasOwn(COPY, key)) throw new Error(`Unknown existing business label: ${key}`);
  return lang === "hi" ? COPY[key] : key;
}
