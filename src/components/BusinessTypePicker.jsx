import React from 'react';
import { Store, Check } from 'lucide-react';
import { BUSINESS_TYPES, businessTypeById, applyBusinessType, pick } from '../core/businessTypes.js';

/** "Business type" block shown under All tools. Choosing a type tunes units, hints, terms and document names. */
export default function BusinessTypePicker({ lang = 'en', profile = {}, onChange }) {
  const isHi = lang === 'hi';
  const current = businessTypeById(profile.businessCategory);
  const choose = (id) => onChange?.((previous) => applyBusinessType(previous, previous.businessCategory === id ? '' : id, lang));
  return (
    <section className="mb-3 rounded-2xl bg-white p-3 shadow-[0_1px_3px_rgba(0,0,0,0.08)]" aria-label={isHi ? 'व्यवसाय का प्रकार' : 'Business type'}>
      <div className="mb-2 flex items-center gap-1.5 text-[12px] font-bold text-[#6C6C70]">
        <Store className="h-3.5 w-3.5" />
        <span>{isHi ? 'व्यवसाय का प्रकार' : 'Business type'}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {BUSINESS_TYPES.map((type) => {
          const on = current?.id === type.id;
          return (
            <button key={type.id} type="button" aria-pressed={on} onClick={() => choose(type.id)}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[12px] font-semibold transition active:scale-95 ${on ? 'bg-[#007AFF] text-white' : 'bg-[#F2F2F7] text-[#1C1C1E]'}`}>
              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              <span>{isHi ? type.hi : type.en}</span>
            </button>
          );
        })}
      </div>
      {current && (
        <div className="mt-2.5 space-y-1 rounded-xl bg-[#F8FAFC] p-2.5 text-[12px] leading-snug text-[#334155]">
          <div><span className="font-bold">{isHi ? 'दस्तावेज़' : 'Documents'}:</span> {pick(current.quote, lang)} · {pick(current.invoice, lang)}</div>
          <div><span className="font-bold">{isHi ? 'इकाइयाँ' : 'Units'}:</span> {current.units.join(', ')}</div>
          <div><span className="font-bold">{isHi ? 'विवरण' : 'Detail'}:</span> {pick(current.measure, lang)}</div>
        </div>
      )}
    </section>
  );
}
