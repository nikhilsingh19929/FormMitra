/**
 * 100% offline Indian Postal PIN code -> State/UT & major District/City resolver.
 * Zero network calls so customer documents never leave the device.
 */

const PREFIX_3_STATE_OVERRIDE = {
  160: 'Chandigarh',
  194: 'Ladakh',
  246: 'Uttarakhand',
  247: 'Uttarakhand',
  248: 'Uttarakhand',
  249: 'Uttarakhand',
  262: 'Uttarakhand',
  263: 'Uttarakhand',
  403: 'Goa',
  605: 'Puducherry',
  609: 'Puducherry',
  737: 'Sikkim',
  744: 'Andaman and Nicobar Islands',
  790: 'Arunachal Pradesh',
  791: 'Arunachal Pradesh',
  792: 'Arunachal Pradesh',
  793: 'Meghalaya',
  794: 'Meghalaya',
  795: 'Manipur',
  796: 'Mizoram',
  797: 'Nagaland',
  798: 'Nagaland',
  799: 'Tripura',
};

const PREFIX_2_STATE = {
  11: 'Delhi',
  12: 'Haryana',
  13: 'Haryana',
  14: 'Punjab',
  15: 'Punjab',
  16: 'Punjab',
  17: 'Himachal Pradesh',
  18: 'Jammu and Kashmir',
  19: 'Jammu and Kashmir',
  20: 'Uttar Pradesh',
  21: 'Uttar Pradesh',
  22: 'Uttar Pradesh',
  23: 'Uttar Pradesh',
  24: 'Uttar Pradesh',
  25: 'Uttar Pradesh',
  26: 'Uttar Pradesh',
  27: 'Uttar Pradesh',
  28: 'Uttar Pradesh',
  30: 'Rajasthan',
  31: 'Rajasthan',
  32: 'Rajasthan',
  33: 'Rajasthan',
  34: 'Rajasthan',
  36: 'Gujarat',
  37: 'Gujarat',
  38: 'Gujarat',
  39: 'Gujarat',
  40: 'Maharashtra',
  41: 'Maharashtra',
  42: 'Maharashtra',
  43: 'Maharashtra',
  44: 'Maharashtra',
  45: 'Madhya Pradesh',
  46: 'Madhya Pradesh',
  47: 'Madhya Pradesh',
  48: 'Madhya Pradesh',
  49: 'Chhattisgarh',
  50: 'Telangana',
  51: 'Andhra Pradesh',
  52: 'Andhra Pradesh',
  53: 'Andhra Pradesh',
  56: 'Karnataka',
  57: 'Karnataka',
  58: 'Karnataka',
  59: 'Karnataka',
  60: 'Tamil Nadu',
  61: 'Tamil Nadu',
  62: 'Tamil Nadu',
  63: 'Tamil Nadu',
  64: 'Tamil Nadu',
  67: 'Kerala',
  68: 'Kerala',
  69: 'Kerala',
  70: 'West Bengal',
  71: 'West Bengal',
  72: 'West Bengal',
  73: 'West Bengal',
  74: 'West Bengal',
  75: 'Odisha',
  76: 'Odisha',
  77: 'Odisha',
  78: 'Assam',
  80: 'Bihar',
  81: 'Bihar',
  82: 'Jharkhand',
  83: 'Jharkhand',
  84: 'Bihar',
  85: 'Bihar',
};

const PREFIX_3_DISTRICT = {
  110: 'New Delhi',
  121: 'Faridabad',
  122: 'Gurugram',
  131: 'Sonipat',
  132: 'Karnal',
  133: 'Ambala',
  134: 'Panchkula',
  141: 'Ludhiana',
  143: 'Amritsar',
  144: 'Jalandhar',
  147: 'Patiala',
  160: 'Chandigarh',
  171: 'Shimla',
  176: 'Kangra',
  180: 'Jammu',
  190: 'Srinagar',
  201: 'Ghaziabad',
  202: 'Aligarh',
  208: 'Kanpur Nagar',
  211: 'Prayagraj',
  221: 'Varanasi',
  224: 'Ayodhya',
  226: 'Lucknow',
  244: 'Moradabad',
  248: 'Dehradun',
  250: 'Meerut',
  263: 'Nainital',
  273: 'Gorakhpur',
  282: 'Agra',
  284: 'Jhansi',
  302: 'Jaipur',
  305: 'Ajmer',
  313: 'Udaipur',
  324: 'Kota',
  334: 'Bikaner',
  342: 'Jodhpur',
  360: 'Rajkot',
  364: 'Bhavnagar',
  380: 'Ahmedabad',
  382: 'Gandhinagar',
  390: 'Vadodara',
  395: 'Surat',
  400: 'Mumbai',
  401: 'Palghar',
  402: 'Raigad',
  403: 'North Goa',
  410: 'Raigad',
  411: 'Pune',
  412: 'Pune',
  413: 'Solapur',
  414: 'Ahmednagar',
  415: 'Satara',
  416: 'Kolhapur',
  421: 'Thane',
  422: 'Nashik',
  424: 'Jalgaon',
  425: 'Jalgaon',
  431: 'Chhatrapati Sambhajinagar',
  440: 'Nagpur',
  442: 'Chandrapur',
  444: 'Amravati',
  452: 'Indore',
  456: 'Ujjain',
  462: 'Bhopal',
  474: 'Gwalior',
  482: 'Jabalpur',
  490: 'Durg',
  492: 'Raipur',
  500: 'Hyderabad',
  501: 'Rangareddy',
  506: 'Warangal',
  515: 'Anantapur',
  517: 'Tirupati',
  520: 'NTR',
  522: 'Guntur',
  530: 'Visakhapatnam',
  533: 'Kakinada',
  560: 'Bengaluru',
  562: 'Bengaluru Rural',
  570: 'Mysuru',
  575: 'Dakshina Kannada',
  580: 'Dharwad',
  585: 'Kalaburagi',
  590: 'Belagavi',
  600: 'Chennai',
  602: 'Thiruvallur',
  603: 'Chengalpattu',
  605: 'Puducherry',
  620: 'Tiruchirappalli',
  625: 'Madurai',
  636: 'Salem',
  641: 'Coimbatore',
  673: 'Kozhikode',
  680: 'Thrissur',
  682: 'Ernakulam',
  695: 'Thiruvananthapuram',
  700: 'Kolkata',
  711: 'Howrah',
  712: 'Hooghly',
  713: 'Purba Bardhaman',
  721: 'Paschim Medinipur',
  734: 'Darjeeling',
  751: 'Khordha',
  753: 'Cuttack',
  769: 'Sundargarh',
  781: 'Kamrup Metropolitan',
  800: 'Patna',
  812: 'Bhagalpur',
  823: 'Gaya',
  826: 'Dhanbad',
  831: 'East Singhbhum',
  834: 'Ranchi',
  842: 'Muzaffarpur',
  846: 'Darbhanga',
  851: 'Begusarai',
};

function editDistance(a, b) {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  const m = s1.length;
  const n = s2.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * Resolves valid 6-digit Indian PIN code into `{ state, district }` offline.
 */
export function lookupIndianPincode(pincode) {
  const pin = String(pincode || '').replace(/\D/g, '');
  if (!/^[1-8]\d{5}$/.test(pin)) return { state: '', district: '' };
  const p3 = Number(pin.slice(0, 3));
  const p2 = Number(pin.slice(0, 2));
  const state = PREFIX_3_STATE_OVERRIDE[p3] || PREFIX_2_STATE[p2] || '';
  const district = PREFIX_3_DISTRICT[p3] || '';
  return { state, district };
}

/**
 * Repairs OCR-garbled District names using offline PIN prefix metadata
 * without overriding valid rural/sub-district names.
 */
export function resolveDistrictWithPincode(ocrDistrict, pincode) {
  const cleanOcr = (ocrDistrict || '').replace(/[^A-Za-z\s]/g, '').trim();
  const { district: pinDist } = lookupIndianPincode(pincode);
  if (!cleanOcr) return pinDist;
  if (!pinDist) return cleanOcr;

  // Metro city PINs (e.g. Mumbai 400xxx) unambiguously belong to that single district
  if (pincode.startsWith('400') || pincode.startsWith('110') || pincode.startsWith('700') || pincode.startsWith('600')) {
    return pinDist;
  }

  // Repair OCR typos like "Mupae" -> "Mumbai", "Puen" -> "Pune", "Nagpr" -> "Nagpur"
  const dist = editDistance(cleanOcr, pinDist);
  const sameInitial = cleanOcr[0]?.toLowerCase() === pinDist[0]?.toLowerCase();
  if (sameInitial && dist <= Math.max(3, Math.floor(pinDist.length * 0.5))) {
    return pinDist;
  }
  return cleanOcr;
}
