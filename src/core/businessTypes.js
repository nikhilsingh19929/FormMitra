// Business-type presets. Purely additive: nothing here runs until a type is chosen,
// and choosing "none" keeps every existing label, document title and default untouched.
// Each preset only supplies suggestions (units, hints, terms, document names).
const T = (en, hi) => ({ en, hi });

export const BUSINESS_TYPES = Object.freeze([
  { id: 'kirana', en: 'Kirana / General Store', hi: 'किराना / जनरल स्टोर',
    units: ['kg', 'g', 'pcs', 'pkt', 'ltr', 'dozen'], measure: T('Brand / Pack', 'ब्रांड / पैक'),
    quote: T('Estimate', 'अनुमान'), invoice: T('Cash Memo', 'कैश मेमो'),
    terms: T('Goods once sold will not be taken back. Please check items at the time of delivery.', 'बिका हुआ माल वापस नहीं होगा। कृपया डिलीवरी के समय सामान जाँच लें।') },
  { id: 'garments', en: 'Garments / Boutique / Tailor', hi: 'कपड़े / बुटीक / दर्ज़ी',
    units: ['pcs', 'mtr', 'set', 'pair'], measure: T('Size / Colour', 'साइज़ / रंग'),
    quote: T('Order Estimate', 'ऑर्डर अनुमान'), invoice: T('Bill', 'बिल'),
    terms: T('Advance is required for stitching orders. Exchange within 7 days with bill. Delivery as per the date given.', 'सिलाई ऑर्डर पर अग्रिम आवश्यक है। बिल के साथ 7 दिन में बदलाव। डिलीवरी दी गई तारीख पर।') },
  { id: 'electronics', en: 'Electronics / Mobile / Appliances', hi: 'इलेक्ट्रॉनिक्स / मोबाइल / उपकरण',
    units: ['pcs', 'set', 'unit'], measure: T('Model / IMEI / Serial', 'मॉडल / IMEI / सीरियल'),
    quote: T('Quotation', 'कोटेशन'), invoice: T('Tax Invoice', 'टैक्स इनवॉइस'),
    terms: T('Warranty as per manufacturer terms. Physical or water damage is not covered. Keep this bill for service.', 'वारंटी निर्माता की शर्तों के अनुसार। टूट-फूट या पानी से नुकसान शामिल नहीं। सर्विस के लिए बिल सँभालकर रखें।') },
  { id: 'pharmacy', en: 'Medical / Pharmacy', hi: 'मेडिकल / फार्मेसी',
    units: ['strip', 'tab', 'btl', 'box', 'pcs'], measure: T('Batch / Expiry', 'बैच / एक्सपायरी'),
    quote: T('Estimate', 'अनुमान'), invoice: T('Cash / Credit Memo', 'कैश / उधार मेमो'),
    terms: T('Please check batch and expiry at the time of purchase. Medicines once sold will not be taken back.', 'कृपया खरीदते समय बैच और एक्सपायरी जाँच लें। बिकी दवाइयाँ वापस नहीं होंगी।') },
  { id: 'hardware', en: 'Hardware / Paint / Building Material', hi: 'हार्डवेयर / पेंट / निर्माण सामग्री',
    units: ['pcs', 'kg', 'bag', 'mtr', 'ft', 'ltr', 'sq ft'], measure: T('Size / Brand / Grade', 'साइज़ / ब्रांड / ग्रेड'),
    quote: T('Quotation', 'कोटेशन'), invoice: T('Tax Invoice', 'टैक्स इनवॉइस'),
    terms: T('Rates valid for 7 days. Transport and unloading extra. Material once sold will not be taken back.', 'दरें 7 दिन के लिए मान्य। ढुलाई और उतराई अलग। बिका माल वापस नहीं होगा।') },
  { id: 'contractor', en: 'Contractor / Civil / Painting', hi: 'ठेकेदार / सिविल / पेंटिंग',
    units: ['sq ft', 'sq mtr', 'rft', 'nos', 'day', 'lump sum'], measure: T('Area / Size', 'क्षेत्रफल / साइज़'),
    quote: T('Work Quotation', 'कार्य कोटेशन'), invoice: T('Work Invoice', 'कार्य इनवॉइस'),
    terms: T('50% advance with order, stage payment during work and balance on completion. Quotation valid for 15 days. Extra work will be charged separately.', 'ऑर्डर पर 50% अग्रिम, काम के दौरान किस्त और पूरा होने पर शेष। कोटेशन 15 दिन मान्य। अतिरिक्त काम का अलग शुल्क।') },
  { id: 'interior', en: 'Interior / Furniture / Carpenter', hi: 'इंटीरियर / फर्नीचर / बढ़ई',
    units: ['sq ft', 'rft', 'pcs', 'set', 'nos'], measure: T('Size (L×W×H) / Finish', 'माप (ल×चौ×ऊ) / फिनिश'),
    quote: T('Work Quotation', 'कार्य कोटेशन'), invoice: T('Invoice', 'इनवॉइस'),
    terms: T('50% advance, 40% before delivery and 10% after installation. Final measurements at site will apply. Colour and finish as approved.', '50% अग्रिम, 40% डिलीवरी से पहले और 10% फिटिंग के बाद। साइट का अंतिम माप मान्य। रंग व फिनिश स्वीकृति अनुसार।') },
  { id: 'services', en: 'Electrician / Plumber / Repair', hi: 'इलेक्ट्रीशियन / प्लंबर / रिपेयर',
    units: ['job', 'visit', 'pt', 'mtr', 'pcs', 'hour'], measure: T('Brand / Model', 'ब्रांड / मॉडल'),
    quote: T('Service Estimate', 'सर्विस अनुमान'), invoice: T('Service Bill', 'सर्विस बिल'),
    terms: T('Spare parts are charged extra. Service warranty applies only to the work done and the parts replaced.', 'स्पेयर पार्ट्स अलग से लगेंगे। सर्विस वारंटी केवल किए गए काम और बदले गए पार्ट्स पर।') },
  { id: 'printing', en: 'Printing / Flex / Signage / Studio', hi: 'प्रिंटिंग / फ्लेक्स / साइनेज / स्टूडियो',
    units: ['sq ft', 'pcs', 'copies', 'set', 'page'], measure: T('Size / Paper / GSM', 'साइज़ / पेपर / GSM'),
    quote: T('Job Quotation', 'जॉब कोटेशन'), invoice: T('Job Invoice', 'जॉब इनवॉइस'),
    terms: T('Advance with order. Work starts after design approval. Colour may vary slightly between screen and print.', 'ऑर्डर पर अग्रिम। डिज़ाइन मंज़ूरी के बाद काम शुरू। स्क्रीन और प्रिंट के रंग में थोड़ा अंतर संभव।') },
  { id: 'restaurant', en: 'Restaurant / Caterer / Sweets', hi: 'रेस्टोरेंट / कैटरर / मिठाई',
    units: ['plate', 'kg', 'pcs', 'ltr', 'box'], measure: T('Variety / Pack', 'किस्म / पैक'),
    quote: T('Catering Quotation', 'कैटरिंग कोटेशन'), invoice: T('Bill', 'बिल'),
    terms: T('Advance confirms the booking. Final guest count to be confirmed 2 days before the event. Rates are per plate unless stated.', 'अग्रिम से बुकिंग पक्की होगी। कार्यक्रम से 2 दिन पहले अंतिम संख्या बताएं। दर प्रति प्लेट, अन्यथा लिखे अनुसार।') },
  { id: 'transport', en: 'Transport / Travel / Vehicle Rental', hi: 'ट्रांसपोर्ट / ट्रैवल / वाहन किराया',
    units: ['km', 'trip', 'day', 'hour', 'ton'], measure: T('Route / Vehicle No.', 'रूट / गाड़ी नंबर'),
    quote: T('Rate Quotation', 'दर कोटेशन'), invoice: T('Freight / Trip Bill', 'भाड़ा / ट्रिप बिल'),
    terms: T('Toll, parking and permit charges are extra. Waiting charges apply after the free time.', 'टोल, पार्किंग और परमिट शुल्क अलग। निःशुल्क समय के बाद वेटिंग चार्ज लगेगा।') },
  { id: 'jewellery', en: 'Jewellery', hi: 'ज्वेलरी',
    units: ['gm', 'pcs', 'pair', 'set'], measure: T('Purity / Net Weight', 'शुद्धता / शुद्ध वज़न'),
    quote: T('Estimate', 'अनुमान'), invoice: T('Invoice', 'इनवॉइस'),
    terms: T('Rate as per the day. Making charges are shown separately. Exchange value as per purity test.', 'दर उसी दिन के अनुसार। मेकिंग चार्ज अलग दर्शाया गया है। एक्सचेंज वैल्यू शुद्धता जाँच अनुसार।') },
  { id: 'wholesale', en: 'Wholesale / Distributor', hi: 'थोक / वितरक',
    units: ['box', 'carton', 'pcs', 'kg', 'bag'], measure: T('HSN / Pack', 'HSN / पैक'),
    quote: T('Proforma / Quotation', 'प्रोफॉर्मा / कोटेशन'), invoice: T('Tax Invoice', 'टैक्स इनवॉइस'),
    terms: T('Payment within the agreed credit days. Goods travel at buyer risk. Disputes only within 48 hours of delivery.', 'सहमत क्रेडिट दिनों में भुगतान। माल क्रेता के जोखिम पर। विवाद केवल डिलीवरी के 48 घंटे में।') },
  { id: 'freelance', en: 'Freelancer / Consultant / Coaching', hi: 'फ्रीलांसर / सलाहकार / कोचिंग',
    units: ['project', 'hour', 'session', 'month', 'day'], measure: T('Scope / Period', 'कार्य / अवधि'),
    quote: T('Proposal / Quotation', 'प्रस्ताव / कोटेशन'), invoice: T('Invoice', 'इनवॉइस'),
    terms: T('Advance before work begins. Balance on delivery or monthly as agreed. Revisions beyond the agreed scope are chargeable.', 'काम शुरू होने से पहले अग्रिम। शेष डिलीवरी पर या मासिक। तय दायरे से अधिक बदलाव का शुल्क।') },
]);

export const businessTypeById = id => BUSINESS_TYPES.find(row => row.id === id) || null;
export const pick = (value, lang) => (value ? (lang === 'hi' ? value.hi : value.en) : '');

/** Profile patch for a chosen type. Existing user-typed values are never overwritten. */
export function applyBusinessType(profile = {}, id, lang = 'en') {
  const type = businessTypeById(id);
  if (!type) return { ...profile, businessCategory: '' };
  const previous = businessTypeById(profile.businessCategory);
  // Overwrite only values that are blank or still equal to the previous preset's own suggestion.
  const keep = (current, oldSuggestion) => (current && current !== oldSuggestion ? current : null);
  const terms = keep(profile.terms, previous && [previous.terms.en, previous.terms.hi].find(v => v === profile.terms)) ?? pick(type.terms, lang);
  const workType = keep(profile.workType, previous && [previous.en, previous.hi].find(v => v === profile.workType)) ?? pick({ en: type.en, hi: type.hi }, lang);
  return { ...profile, businessCategory: type.id, terms: terms.slice(0, 1500), workType: workType.slice(0, 160) };
}

// Quotation-family documents convert to invoices; invoice-family documents are billed and tracked for payment.
export const DOC_FORMATS = Object.freeze({
  quotation: Object.freeze([
    { id: 'quotation', en: 'Quotation', hi: 'कोटेशन' },
    { id: 'estimate', en: 'Estimate', hi: 'अनुमान' },
    { id: 'proforma', en: 'Proforma Invoice', hi: 'प्रोफॉर्मा इनवॉइस' },
    { id: 'order_confirmation', en: 'Order Confirmation', hi: 'ऑर्डर कन्फर्मेशन' },
  ]),
  invoice: Object.freeze([
    { id: 'invoice', en: 'Invoice', hi: 'इनवॉइस' },
    { id: 'tax_invoice', en: 'Tax Invoice', hi: 'टैक्स इनवॉइस' },
    { id: 'bill_of_supply', en: 'Bill of Supply', hi: 'बिल ऑफ सप्लाई' },
    { id: 'cash_memo', en: 'Cash Memo', hi: 'कैश मेमो' },
    { id: 'bill', en: 'Bill', hi: 'बिल' },
  ]),
});

export function docFormatOptions(kind, categoryId, lang = 'en') {
  const family = kind === 'invoice' ? 'invoice' : 'quotation';
  const type = businessTypeById(categoryId);
  const defaultLabel = type
    ? pick(family === 'invoice' ? type.invoice : type.quote, lang)
    : pick(DOC_FORMATS[family][0], lang);
  const alternatives = DOC_FORMATS[family]
    .filter(row => pick(row, lang) !== defaultLabel);
  return [
    { id: '', label: defaultLabel },
    ...alternatives.map(row => ({ id: row.id, label: pick(row, lang) })),
  ];
}

export function docFormatLabel(docType, kind, lang = 'en') {
  const family = kind === 'invoice' ? 'invoice' : 'quotation';
  const row = DOC_FORMATS[family].find(item => item.id === docType);
  return row ? pick(row, lang) : '';
}

export const INVOCATIONS = Object.freeze([
  '॥ श्री गणेशाय नमः ॥', 'ॐ', '॥ श्री राम ॥', 'जय श्री राम', 'जय श्री कृष्ण', 'ॐ नमः शिवाय',
  'जय माता दी', 'जय बजरंग बली', '॥ श्री लक्ष्मी नमः ॥', 'ॐ साईं राम', 'जय जिनेन्द्र',
  'वाहेगुरु जी का खालसा, वाहेगुरु जी की फतेह', '786',
]);
