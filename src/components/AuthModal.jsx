import React, { useEffect, useState } from 'react';
import { SheetFrame } from './BottomSheet';
import { X, User, RefreshCw, LogOut, ShieldCheck } from 'lucide-react';
import { loginAccount, logoutAccount, signupAccount } from '../utils/accountSync';

export default function AuthModal({
  open,
  onClose,
  lang = 'en',
  user = null,
  onUserChange = null,
  onSyncNow = null,
  syncStatus = '',
  lastSyncedAt = null,
  isExtension = false,
}) {
  const [tab, setTab] = useState('login'); // 'login' | 'signup'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
  }, [open, tab]);

  if (!open) return null;

  const isHi = lang === 'hi';
  const ui = (en, hi) => (isHi ? hi : en);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    setBusy(true);
    setError('');
    try {
      const nextUser =
        tab === 'signup'
          ? await signupAccount({ identifier: identifier.trim(), password, name: name.trim() }, { isExtension })
          : await loginAccount({ identifier: identifier.trim(), password }, { isExtension });
      onUserChange?.(nextUser);
      setPassword('');
    } catch (err) {
      setError(err?.message || ui('Unable to complete request.', 'अनुरोध पूरा नहीं हो सका।'));
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    setError('');
    try {
      await logoutAccount({ isExtension });
      onUserChange?.(null);
    } catch {
      onUserChange?.(null);
    } finally {
      setBusy(false);
    }
  };

  const formattedSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(isHi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <SheetFrame
      onClose={onClose}
      overlayClassName="z-50 bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      panelClassName="bg-white border border-[#CBD5E1] rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#EFF6FF] text-[#007AFF] flex items-center justify-center shrink-0">
            <User className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold text-[#0F172A] leading-snug">
              {user ? ui('Account & Cloud Sync', 'खाता एवं क्लाउड सिंक') : ui('Account (Optional)', 'खाता (वैकल्पिक)')}
            </h3>
            <p className="text-xs text-[#64748B]">
              {user
                ? ui('BizMitra workspace syncs to your account.', 'BizMitra कार्यक्षेत्र आपके खाते से सिंक होता है।')
                : ui('Sign in to back up and sync BizMitra across devices.', 'सभी डिवाइस पर BizMitra बैकअप और सिंक के लिए साइन इन करें।')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Account Modal"
          className="p-1.5 rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {error && (
        <div className="mt-3 p-2.5 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-bold text-[#BE123C]">
          {error}
        </div>
      )}

      {user ? (
        <div className="mt-4 space-y-3">
          <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#0F172A] truncate">
                {user.name || user.phone || user.email}
              </span>
              {user.role === 'admin' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-[10px] font-extrabold">
                  <ShieldCheck className="w-3 h-3" />
                  Admin
                </span>
              )}
            </div>
            <div className="text-xs text-[#475569]">
              {user.phone ? user.phone : user.email}
            </div>
            {(syncStatus || formattedSync) && (
              <div className="text-[11px] font-semibold text-[#047857] pt-1">
                {syncStatus || `${ui('Last synced at', 'अंतिम सिंक')}: ${formattedSync}`}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            {onSyncNow && (
              <button
                type="button"
                disabled={busy}
                onClick={onSyncNow}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-[#007AFF] hover:bg-[#0062CC] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{ui('Sync Now', 'अभी सिंक करें')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleLogout}
              className="py-2.5 px-4 rounded-2xl border border-[#CBD5E1] text-xs sm:text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{ui('Sign Out', 'साइन आउट')}</span>
            </button>
          </div>

          {user.role === 'admin' && !isExtension && (
            <a
              href="/fm-gate-94k7x.html"
              className="block w-full text-center py-2.5 px-3 rounded-2xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-xs font-extrabold text-[#0F172A]"
            >
              {ui('Open Admin Console', 'एडमिन कंसोल खोलें')}
            </a>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F1F5F9] p-1">
            {[
              ['login', ui('Sign In', 'साइन इन')],
              ['signup', ui('Sign Up', 'नया खाता')],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                  tab === id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'signup' && (
            <div>
              <label className="block text-[11px] font-bold uppercase text-[#475569] mb-1">
                {ui('Shop / Your Name (optional)', 'दुकान / आपका नाम (वैकल्पिक)')}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={ui('e.g. Verma Cyber Cafe', 'उदा. वर्मा साइबर कैफे')}
                className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-sm font-semibold text-[#0F172A]"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase text-[#475569] mb-1">
              {ui('Mobile Number or Email', 'मोबाइल नंबर या ईमेल')}
            </label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={ui('10-digit mobile or email', '10 अंकों का मोबाइल या ईमेल')}
              autoComplete="username"
              required
              className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-sm font-semibold text-[#0F172A]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-[#475569] mb-1">
              {ui('Password', 'पासवर्ड')}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={ui('Minimum 6 characters', 'कम से कम 6 अक्षर')}
              autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
              minLength={6}
              required
              className="w-full px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-sm font-semibold text-[#0F172A]"
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-3 rounded-2xl border border-[#CBD5E1] text-xs sm:text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              {ui('Continue Offline', 'बिना खाते जारी रखें')}
            </button>
            <button
              type="submit"
              disabled={busy || !identifier.trim() || password.length < 6}
              className="flex-1 py-2.5 px-3 rounded-2xl bg-[#007AFF] hover:bg-[#0062CC] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              {busy ? '...' : tab === 'signup' ? ui('Create Account', 'खाता बनाएँ') : ui('Sign In', 'साइन इन')}
            </button>
          </div>
        </form>
      )}
    </SheetFrame>
  );
}
