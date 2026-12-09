import React, { useEffect, useState } from 'react';
import { SheetFrame } from './BottomSheet';
import { X, Check, MessageSquare, KeyRound } from 'lucide-react';
import { getSavedProAccessKey, saveProAccessKey, verifyProKeyOnServer } from '../utils/documentReader';

export default function ProModal({ open, onClose, lang = 'en', notice = '' }) {
  const [keyInput, setKeyInput] = useState('');
  const [savedKey, setSavedKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [keyStatusMsg, setKeyStatusMsg] = useState('');
  const [keyError, setKeyError] = useState('');

  useEffect(() => {
    if (!open) return;
    const current = getSavedProAccessKey();
    setSavedKey(current);
    setKeyInput(current);
    setKeyError('');
    setKeyStatusMsg('');
  }, [open]);

  if (!open) return null;

  const isHi = lang === 'hi';
  const paymentUrl = import.meta.env?.VITE_PRO_PAYMENT_URL || '';

  const handleActivate = async (e) => {
    e.preventDefault();
    const clean = keyInput.trim();
    if (!clean) return;
    setChecking(true);
    setKeyError('');
    setKeyStatusMsg('');
    try {
      const res = await verifyProKeyOnServer(clean);
      if (!res.ok) {
        setKeyError(res.error || (isHi ? 'कुंजी अमान्य या समाप्त हो गई है।' : 'Invalid or expired Pro access key.'));
        return;
      }
      setSavedKey(clean);
      setKeyStatusMsg(
        res.label
          ? `${isHi ? 'सक्रिय' : 'Activated'}: ${res.label}`
          : (isHi ? 'Pro कुंजी सक्रिय हो गई है।' : 'Pro access key activated.')
      );
    } catch {
      setKeyError(isHi ? 'सत्यापन में त्रुटि, कृपया पुनः प्रयास करें।' : 'Could not verify right now. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <SheetFrame onClose={onClose} overlayClassName="z-50 bg-black/50 backdrop-blur-xs p-0 sm:p-4" panelClassName="bg-white border border-[#CBD5E1] rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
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

        {notice && (
          <div className="mt-3 p-2.5 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-xs font-bold text-[#92400E]">
            {notice}
          </div>
        )}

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

        <ul className="mt-3.5 space-y-2 text-xs sm:text-sm text-[#1E293B]">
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
              <strong>{isHi ? 'लॉन्च ऑफर:' : 'Launch Offer:'}</strong>{' '}
              {isHi ? 'सिर्फ ₹99/महीना (कोई सालाना बंधन नहीं)' : 'Just ₹99/month (start or pause anytime)'}
            </span>
          </li>
        </ul>

        {/* Activate Pro Access Key */}
        <form onSubmit={handleActivate} className="mt-4 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-[#334155]">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{isHi ? 'पहले से Pro कुंजी है?' : 'Have a Pro Access Key?'}</span>
            </span>
            {savedKey && (
              <button
                type="button"
                onClick={() => {
                  saveProAccessKey('');
                  setSavedKey('');
                  setKeyInput('');
                  setKeyStatusMsg('');
                  setKeyError('');
                }}
                className="text-[10px] font-bold text-[#DC2626] hover:underline cursor-pointer"
              >
                {isHi ? 'कुंजी हटाएं' : 'Remove'}
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="FM-PRO-XXXXX-XXXXX"
              className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-[#CBD5E1] text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
            />
            <button
              type="submit"
              disabled={checking || !keyInput.trim()}
              className="px-3.5 py-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {checking ? '...' : (isHi ? 'सक्रिय करें' : 'Activate')}
            </button>
          </div>
          {keyStatusMsg && <div className="text-[11px] font-bold text-[#047857]">{keyStatusMsg}</div>}
          {keyError && <div className="text-[11px] font-bold text-[#DC2626]">{keyError}</div>}
        </form>

        <div className="mt-4 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 rounded-2xl border border-[#CBD5E1] text-xs sm:text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
          >
            {isHi ? 'फ्री में जारी रखें' : 'Continue Free'}
          </button>
          <a href={paymentUrl || "https://wa.me/971502384197?text=Hi%2C%20I%20use%20FormMitra%20and%20want%20early%20access%20to%20the%20%E2%82%B999%2Fmonth%20Pro%20plan."}
            target="_blank" rel="noreferrer"
            className="flex-1 py-2.5 px-3 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5">
            {paymentUrl ? <KeyRound className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
            <span>{paymentUrl ? (isHi ? 'Pro भुगतान करें' : 'Pay ₹99/mo') : (isHi ? 'WhatsApp से शुरू करें' : 'Get ₹99/mo Access')}</span>
          </a>
        </div>
    </SheetFrame>
  );
}