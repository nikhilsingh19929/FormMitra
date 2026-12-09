import React from 'react';

export function ChromeLogoIcon({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="#FFFFFF" />
      <path fill="#EA4335" d="M24 3A21 21 0 0 0 6.2 12.9L15 28.2A10.2 10.2 0 0 1 24 13.8h18.4A21 21 0 0 0 24 3z" />
      <path fill="#FBBC05" d="M24 13.8h18.4a21 21 0 0 1-8.5 29l-8.8-15.2a10.2 10.2 0 0 0-1.1-13.8z" />
      <path fill="#34A853" d="M6.2 12.9A21 21 0 0 0 33.9 42.8L25.1 27.6A10.2 10.2 0 0 1 15 28.2L6.2 12.9z" />
      <circle cx="24" cy="24" r="10.2" fill="#FFFFFF" />
      <circle cx="24" cy="24" r="7.8" fill="#4285F4" />
    </svg>
  );
}

export function WhatsAppIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#25D366" />
      <path
        fill="#FFFFFF"
        d="M22.5 18.8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-1.9-.9-3.1-1.7-4.4-3.8-.3-.6.3-.5.9-1.8.1-.2 0-.4 0-.6-.1-.2-.7-1.7-1-2.3-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.3 1.4 3.5c.2.2 2.4 3.7 5.8 5.1 2.1.9 3 .9 4 .8.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.2-.6-.4z"
      />
    </svg>
  );
}

export function FormMitraLogo({ className = 'w-9 h-9' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 128 128" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`fmBg${uid}`} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={`fmShine${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.38" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="120" height="120" rx="28" fill={`url(#fmBg${uid})`} />
      <rect x="4" y="4" width="120" height="60" rx="28" fill={`url(#fmShine${uid})`} />
      <rect x="28" y="24" width="72" height="80" rx="14" fill="#FFFFFF" />
      <rect x="40" y="40" width="48" height="8" rx="4" fill="#1D4ED8" />
      <rect x="40" y="56" width="36" height="8" rx="4" fill="#60A5FA" />
      <rect x="40" y="72" width="24" height="8" rx="4" fill="#93C5FD" />
      <circle cx="88" cy="84" r="22" fill="#10B981" stroke="#FFFFFF" strokeWidth="5" />
      <path d="M79 84 L85 90 L97 78" fill="none" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Glossy Apple-like Squircle with Aadhaar-inspired Sunburst & Tricolor ID Card Emblem
 */
export function AadhaarCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`aadBg${uid}`} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={`aadTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#aadBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#aadTop${uid})`} />
      {/* Mini White Card */}
      <rect x="10" y="15" width="44" height="34" rx="7" fill="#FFFFFF" />
      {/* Tricolor top accent bar */}
      <rect x="10" y="15" width="44" height="5" rx="2.5" fill="#FF9933" />
      <rect x="10" y="19" width="44" height="2" fill="#E2E8F0" />
      {/* Sunburst / Fingerprint Emblem */}
      <circle cx="24" cy="34" r="8" fill="#FEE2E2" />
      <path d="M24 27a7 7 0 0 1 7 7M19 34a5 5 0 0 1 10 0M22 34a2 2 0 0 1 4 0" fill="none" stroke="#DC2626" strokeWidth="2" strokeLinecap="round" />
      <circle cx="24" cy="34" r="1.4" fill="#F59E0B" />
      {/* Text Lines */}
      <rect x="35" y="27" width="14" height="3.2" rx="1.6" fill="#0F172A" />
      <rect x="35" y="33" width="11" height="2.6" rx="1.3" fill="#64748B" />
      <rect x="35" y="38.5" width="14" height="3.2" rx="1.6" fill="#059669" />
    </svg>
  );
}

/**
 * Glossy Tangerine Candy Squircle for Photo & Sign
 */
export function PhotoCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`phoBg${uid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#FB923C" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id={`phoTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#phoBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#phoTop${uid})`} />
      {/* Camera Body */}
      <path d="M19 20h6l2.5-3.5h9L39 20h6a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5V25a5 5 0 0 1 5-5z" fill="#FFFFFF" />
      <circle cx="32" cy="34" r="9.5" fill="#1E293B" />
      <circle cx="32" cy="34" r="6" fill="#38BDF8" />
      <circle cx="30" cy="32" r="2" fill="#FFFFFF" opacity="0.85" />
      <circle cx="43" cy="25" r="2" fill="#F97316" />
    </svg>
  );
}

/**
 * Glossy Mint-Emerald Candy Squircle for PVC Card Print
 */
export function PvcCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`pvcBg${uid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient id={`pvcTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#pvcBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#pvcTop${uid})`} />
      {/* Back Card */}
      <rect x="18" y="14" width="32" height="22" rx="4.5" fill="#A7F3D0" />
      {/* Front Laminated Card */}
      <rect x="13" y="24" width="38" height="26" rx="5.5" fill="#FFFFFF" />
      <circle cx="22.5" cy="34" r="4.5" fill="#10B981" />
      <path d="M16 44c1.2-3 4-4.5 6.5-4.5s5.3 1.5 6.5 4.5" fill="#34D399" />
      <rect x="32" y="31" width="14" height="3" rx="1.5" fill="#0F172A" />
      <rect x="32" y="36.5" width="11" height="2.5" rx="1.25" fill="#64748B" />
      <rect x="32" y="41.5" width="14" height="2.5" rx="1.25" fill="#10B981" />
    </svg>
  );
}

/**
 * Glossy Berry-Red Candy Squircle for Shrink PDF
 */
export function PdfCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`pdfBg${uid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>
        <linearGradient id={`pdfTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#pdfBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#pdfTop${uid})`} />
      {/* Document Sheet */}
      <path d="M18 14h19l11 11v24a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill="#FFFFFF" />
      <path d="M37 14v11h11" fill="#FECDD3" />
      {/* Red PDF Pill */}
      <rect x="19" y="29" width="26" height="10" rx="3" fill="#E11D48" />
      <text x="32" y="36.5" textAnchor="middle" fill="#FFFFFF" fontSize="7.5" fontWeight="900" fontFamily="system-ui, sans-serif">PDF</text>
      {/* Down Arrow */}
      <path d="M32 42v6m-3.5-3 3.5 3.5 3.5-3.5" fill="none" stroke="#E11D48" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Glossy Apple-like Squircle with WhatsApp Document Scanner Corner Frame Emblem
 */
export function ScannerCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`scBg${uid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient id={`scTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#scBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#scTop${uid})`} />
      {/* Page */}
      <rect x="17" y="13" width="30" height="38" rx="4" fill="#FFFFFF" />
      <rect x="22" y="20" width="20" height="3.5" rx="1.7" fill="#059669" />
      <rect x="22" y="27" width="16" height="3" rx="1.5" fill="#A7F3D0" />
      <rect x="22" y="33" width="18" height="3" rx="1.5" fill="#A7F3D0" />
      {/* Corner crop brackets */}
      <path d="M13 21V13h8M43 13h8v8M51 43v8h-8M21 51h-8v-8" fill="none" stroke="#FEF08A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Glossy Apple-like Squircle for Note / Bill to Excel & Table Export
 */
export function NoteExcelCandyIcon({ className = 'w-12 h-12' }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`neBg${uid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#6D28D9" />
        </linearGradient>
        <linearGradient id={`neTop${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#neBg${uid})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#neTop${uid})`} />
      <rect x="13" y="14" width="38" height="36" rx="6" fill="#FFFFFF" />
      <path d="M13 25h38M13 34h38M13 42h38M28 14v36" stroke="#DDD6FE" strokeWidth="2.2" />
      <rect x="17" y="18" width="8" height="4" rx="1.5" fill="#7C3AED" />
      <rect x="32" y="18" width="14" height="4" rx="1.5" fill="#10B981" />
    </svg>
  );
}

/**
 * Exam Preset Mini Emblem Badges (SSC, UPSC, Police, RRB, Passport)
 */
export function ExamEmblem({ id }) {
  if (id === 'pan_uti' || id === 'pan_nsdl') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#E0F2FE] text-[#0369A1] flex items-center justify-center shrink-0 font-black text-[9px] border border-[#7DD3FC]">
        PAN
      </span>
    );
  }
  if (id === 'ssc') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#DBEAFE] text-[#1D4ED8] flex items-center justify-center shrink-0 font-black text-[10px] border border-[#93C5FD]">
        SSC
      </span>
    );
  }
  if (id === 'upsc') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0 font-black text-[9px] border border-[#FCD34D]">
        UPSC
      </span>
    );
  }
  if (id === 'ibps') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#D1FAE5] text-[#047857] flex items-center justify-center shrink-0 font-black text-[9px] border border-[#6EE7B7]">
        IBPS
      </span>
    );
  }
  if (id === 'neet') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0 font-black text-[9px] border border-[#C4B5FD]">
        NEET
      </span>
    );
  }
  if (id === 'mh_police' || id === 'police') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#FEF08A] text-[#854D0E] flex items-center justify-center shrink-0 border border-[#EAB308]">
        <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current"><path d="M12 2l2.6 5.3 5.9.9-4.3 4.2 1 5.9L12 15.5l-5.2 2.8 1-5.9L3.5 8.2l5.9-.9z" /></svg>
      </span>
    );
  }
  if (id === 'rrb') {
    return (
      <span className="w-7 h-7 rounded-lg bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0 font-black text-[10px] border border-[#FCA5A5]">
        RRB
      </span>
    );
  }
  return (
    <span className="w-7 h-7 rounded-lg bg-[#E0E7FF] text-[#1E3A8A] flex items-center justify-center shrink-0 border border-[#A5B4FC]">
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2.2"><circle cx="12" cy="12" r="9" /><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>
    </span>
  );
}
