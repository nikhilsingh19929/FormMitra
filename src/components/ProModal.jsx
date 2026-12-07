import React from 'react';
import { X, Check, MessageSquare } from 'lucide-react';

export default function ProModal({ open, onClose, lang = 'en' }) {
  if (!open) return null;

  const isHi = lang === 'hi';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-[#CBD5E1] rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-block px-2.5 py-0.5 text-[11px] font-extrabold bg-[#FEF3C7] text-[#92400E] rounded-full">
              {isHi ? 'वैकल्पिक PRO प्लान • ₹99/महीना' : 'OPTIONAL PRO PLAN • ₹99/MONTH'}
            </span>
            <h3 className="text-lg font-extrabold text-[#0F172A] mt-2 leading-snug">
              {isHi
                ? 'सुपर-फास्ट प्रोसेसिंग और मुश्किल डॉक्यूमेंट रीडर'
                : 'Super-Fast Processing & Complex Form Docs'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Pro Modal"
            className="p-1.5 rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-[#475569] mt-2.5 leading-relaxed">
          {isHi ? (
            <>
              आधार QR/ज़ेरॉक्स, पैन, पासपोर्ट MRZ, फोटो/साइन, PVC प्रिंट और PDF छोटा करना{' '}
              <strong className="text-[#0F172A]">बिना किसी AI के हमेशा 100% फ्री</strong> रहेगा। Pro प्लान सिर्फ तब काम आता है जब आपको धीमे PC पर भी तुरंत रफ्तार या बड़ी मार्कशीट के नंबर पढ़ने हों:
            </>
          ) : (
            <>
              Aadhaar QR/Xerox, PAN, Passport MRZ, Photo/Sign, PVC Print & PDF Shrink{' '}
              <strong className="text-[#0F172A]">run 100% offline & free without AI</strong>. Upgrade only when you want instant speed on slow PCs or complex tables:
            </>
          )}
        </p>

        <ul className="mt-4 space-y-2.5 text-xs sm:text-sm text-[#1E293B]">
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              {isHi
                ? '10वीं / 12वीं मार्कशीट के सभी विषयों के नंबर और रोल नंबर ऑटो-रीड'
                : '10th / 12th Marksheet subject-wise marks & board roll number extraction'}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              {isHi
                ? 'जाति, आय और निवास प्रमाण पत्र नंबर और तारीख पढ़ना'
                : 'Caste, Income & Domicile certificate number & issue date parsing'}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              {isHi
                ? 'धीमे कैफे PC पर भी धुंधले/कटे कार्ड के लिए सुपर-फास्ट बैकअप रीडिंग'
                : 'Super-fast fallback for damaged or blurry photos on older cafe PCs'}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              <strong>{isHi ? 'लॉन्च ऑफर:' : 'Launch Offer:'}</strong>{' '}
              {isHi ? 'सिर्फ ₹99/महीना (कोई सालाना बंधन नहीं)' : 'Just ₹99/month (start or pause anytime)'}
            </span>
          </li>
        </ul>

        <div className="mt-4 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl text-xs text-[#334155]">
          {isHi
            ? 'शुरुआती कैफे ट्रायल: पीक परीक्षा सीजन में आज़माएं। WhatsApp/UPI से तुरंत एक्टिवेशन लें।'
            : 'Early Cafe Pilot: Test during peak exam season. Instant activation via WhatsApp/UPI.'}
        </div>

        <div className="mt-4 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 rounded-2xl border border-[#CBD5E1] text-xs sm:text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
          >
            {isHi ? 'फ्री में जारी रखें' : 'Continue Free'}
          </button>
          <a
            href="https://wa.me/971502384197?text=Hi%2C%20I%20use%20FormMitra%20and%20want%20early%20access%20to%20the%20%E2%82%B999%2Fmonth%20Pro%20plan."
            target="_blank"
            rel="noreferrer"
            className="flex-1 py-2.5 px-3 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
          >
            <MessageSquare className="w-4 h-4" />
            <span>{isHi ? 'WhatsApp से शुरू करें' : 'Get ₹99/mo Access'}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
