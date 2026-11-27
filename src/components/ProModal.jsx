import React from 'react';
import { X, Check, MessageSquare } from 'lucide-react';

export default function ProModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="bg-white border border-[#CBD5E1] rounded-xl max-w-md w-full p-5 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-block px-2 py-0.5 text-[11px] font-bold bg-[#FEF3C7] text-[#92400E] rounded">
              PRO UPGRADE (OPTIONAL)
            </span>
            <h3 className="text-lg font-bold text-[#0F172A] mt-1.5">
              AI Marksheet & Multi-Page Portal Auto-Fill
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-[#475569] mt-2 leading-relaxed">
          All 4 daily tools (Aadhaar QR Reader, Photo/Sign Resizer, PVC Print, PDF Shrinker) remain{' '}
          <strong className="text-[#0F172A]">100% Free Forever</strong>. Upgrade only when you want automated Vision AI extraction for complex documents:
        </p>

        <ul className="mt-3.5 space-y-2 text-xs text-[#1E293B]">
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
            <span>10th / 12th Marksheet subject-wise marks & board roll number extraction</span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
            <span>Caste, Income & Domicile certificate number/date parsing</span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
            <span>Blurry or damaged non-QR Aadhaar fallback reading</span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
            <span>
              <strong>Start or Pause Anytime:</strong> ₹99 Weekly Exam Pass or ₹299/month (no annual lock-in)
            </span>
          </li>
        </ul>

        <div className="mt-5 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#334155]">
          Early Access Pilot: Test this in your cafe during peak exam season. Request instant activation via WhatsApp/UPI.
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
          >
            Continue Free
          </button>
          <a
            href="https://wa.me/?text=Hi%2C%20I%20use%20FormMitra%20and%20want%20early%20access%20to%20the%20%E2%82%B999%2Fweek%20AI%20Marksheet%20Pro%20pass."
            target="_blank"
            rel="noreferrer"
            className="flex-1 py-2 px-3 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Request Early Access</span>
          </a>
        </div>
      </div>
    </div>
  );
}
