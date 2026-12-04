/**
 * 100% offline Indian Postal PIN code -> State/UT & major District/City resolver.
 * Zero network calls so customer documents never leave the device.
 */

const PIN_LOCALITY_MAP = {
  // Mumbai / MMR high-volume PINs
  400001: { area: 'Fort', district: 'Mumbai', state: 'Maharashtra' },
  400050: { area: 'Bandra West', district: 'Mumbai', state: 'Maharashtra' },
  400051: { area: 'Bandra East', district: 'Mumbai', state: 'Maharashtra' },
  400053: { area: 'Andheri West', district: 'Mumbai', state: 'Maharashtra' },
  400058: { area: 'Andheri West', district: 'Mumbai', state: 'Maharashtra' },
  400059: { area: 'Andheri East', district: 'Mumbai', state: 'Maharashtra' },
  400063: { area: 'Goregaon East', district: 'Mumbai', state: 'Maharashtra' },
  400064: { area: 'Malad West', district: 'Mumbai', state: 'Maharashtra' },
  400066: { area: 'Borivali East', district: 'Mumbai', state: 'Maharashtra' },
  400067: { area: 'Kandivali West', district: 'Mumbai', state: 'Maharashtra' },
  400068: { area: 'Dahisar East', district: 'Mumbai', state: 'Maharashtra' },
  400069: { area: 'Andheri East', district: 'Mumbai', state: 'Maharashtra' },
  400072: { area: 'Powai', district: 'Mumbai', state: 'Maharashtra' },
  400080: { area: 'Mulund West', district: 'Mumbai', state: 'Maharashtra' },
  400081: { area: 'Mulund East', district: 'Mumbai', state: 'Maharashtra' },
  400091: { area: 'Borivali West', district: 'Mumbai', state: 'Maharashtra' },
  400092: { area: 'Borivali West', district: 'Mumbai', state: 'Maharashtra' },
  400095: { area: 'Malad West', district: 'Mumbai', state: 'Maharashtra' },
  400097: { area: 'Malad East', district: 'Mumbai', state: 'Maharashtra' },
  400101: { area: 'Kandivali East', district: 'Mumbai', state: 'Maharashtra' },
  400104: { area: 'Goregaon West', district: 'Mumbai', state: 'Maharashtra' },
  // Thane / Navi Mumbai / Pune / Nagpur
  400601: { area: 'Thane West', district: 'Thane', state: 'Maharashtra' },
  400602: { area: 'Naupada', district: 'Thane', state: 'Maharashtra' },
  400703: { area: 'Vashi', district: 'Thane', state: 'Maharashtra' },
  400705: { area: 'Sanpada', district: 'Thane', state: 'Maharashtra' },
  400706: { area: 'Nerul', district: 'Thane', state: 'Maharashtra' },
  400708: { area: 'Airoli', district: 'Thane', state: 'Maharashtra' },
  410210: { area: 'Kharghar', district: 'Raigad', state: 'Maharashtra' },
  411001: { area: 'Pune Camp', district: 'Pune', state: 'Maharashtra' },
  411014: { area: 'Viman Nagar', district: 'Pune', state: 'Maharashtra' },
  411038: { area: 'Kothrud', district: 'Pune', state: 'Maharashtra' },
  411057: { area: 'Hinjawadi', district: 'Pune', state: 'Maharashtra' },
  440001: { area: 'Sitabuldi', district: 'Nagpur', state: 'Maharashtra' },
  // Delhi / NCR / UP / Rajasthan / Gujarat
  110001: { area: 'Connaught Place', district: 'New Delhi', state: 'Delhi' },
  110025: { area: 'Okhla', district: 'South Delhi', state: 'Delhi' },
  110058: { area: 'Janakpuri', district: 'West Delhi', state: 'Delhi' },
  110085: { area: 'Rohini', district: 'North West Delhi', state: 'Delhi' },
  110092: { area: 'Laxmi Nagar', district: 'East Delhi', state: 'Delhi' },
  122001: { area: 'Gurugram City', district: 'Gurugram', state: 'Haryana' },
  201001: { area: 'Ghaziabad City', district: 'Ghaziabad', state: 'Uttar Pradesh' },
  201301: { area: 'Noida Sector 1', district: 'Gautam Buddha Nagar', state: 'Uttar Pradesh' },
  226001: { area: 'Hazratganj', district: 'Lucknow', state: 'Uttar Pradesh' },
  302001: { area: 'MI Road', district: 'Jaipur', state: 'Rajasthan' },
  380001: { area: 'Lal Darwaja', district: 'Ahmedabad', state: 'Gujarat' },
  395001: { area: 'Nanpura', district: 'Surat', state: 'Gujarat' },
  // South & East Metros
  500001: { area: 'Abids', district: 'Hyderabad', state: 'Telangana' },
  500081: { area: 'Madhapur', district: 'Hyderabad', state: 'Telangana' },
  560001: { area: 'MG Road', district: 'Bengaluru', state: 'Karnataka' },
  560034: { area: 'Koramangala', district: 'Bengaluru', state: 'Karnataka' },
  560066: { area: 'Whitefield', district: 'Bengaluru', state: 'Karnataka' },
  600001: { area: 'George Town', district: 'Chennai', state: 'Tamil Nadu' },
  600040: { area: 'Anna Nagar', district: 'Chennai', state: 'Tamil Nadu' },
  700001: { area: 'BBD Bagh', district: 'Kolkata', state: 'West Bengal' },
  700091: { area: 'Salt Lake', district: 'Kolkata', state: 'West Bengal' },
  800001: { area: 'Patna GPO', district: 'Patna', state: 'Bihar' },
};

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
 * Resolves valid 6-digit Indian PIN code into `{ state, district, area, known }` offline.
 */
export function lookupIndianPincodeDetails(pincode) {
  const pin = String(pincode || '').replace(/\D/g, '');
  if (!/^[1-8]\d{5}$/.test(pin)) return { state: '', district: '', area: '', known: false };
  const exact = PIN_LOCALITY_MAP[pin];
  if (exact) {
    return {
      state: exact.state,
      district: exact.district,
      area: exact.area,
      known: true,
    };
  }
  const p3 = Number(pin.slice(0, 3));
  const p2 = Number(pin.slice(0, 2));
  const state = PREFIX_3_STATE_OVERRIDE[p3] || PREFIX_2_STATE[p2] || '';
  const district = PREFIX_3_DISTRICT[p3] || '';
  return { state, district, area: '', known: Boolean(state) };
}

/**
 * Resolves valid 6-digit Indian PIN code into `{ state, district }` offline.
 */
export function lookupIndianPincode(pincode) {
  const { state, district } = lookupIndianPincodeDetails(pincode);
  return { state, district };
}

/**
 * Restores a dropped directional suffix or locality name (e.g. "Malad" -> "Malad East" for 400097)
 * using the offline PIN locality table without duplicating already-present text.
 */
export function restoreAddressAreaWithPincode(address, pincode) {
  const addr = String(address || '').trim();
  const { area } = lookupIndianPincodeDetails(pincode);
  if (!addr || !area) return addr;

  const lower = addr.toLowerCase();
  if (lower.includes(area.toLowerCase())) return addr;

  // Check if the base locality (e.g. "Malad" in "Malad East") exists without its East/West/North/South suffix
  const dirMatch = area.match(/^(.+?)\s+(East|West|North|South)$/i);
  if (dirMatch) {
    const base = dirMatch[1].trim();
    const baseRe = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b(?!\\s+(?:East|West|North|South)\\b)`, 'i');
    if (baseRe.test(addr)) {
      return addr.replace(baseRe, area);
    }
  }
  return addr;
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
