import React, { useEffect, useMemo, useState } from 'react';
import { Lock, KeyRound, Plus, Copy, Check, RefreshCw, Pause, Play, Trash2, CalendarPlus, LogOut, Search, ShieldCheck, AlertCircle, Users } from 'lucide-react';
import { fetchMe, getSavedAuthToken, loginAccount, logoutAccount } from '../utils/accountSync';

const ADMIN_SESSION_STORAGE = 'fm_admin_session_secret';

function formatDate(ts) {
  if (!ts) return 'Unlimited';
  try {
    return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '-';
  }
}

function keyStatus(item) {
  if (!item.active) return { label: 'Paused', cls: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]' };
  if (item.expiresAt != null && Date.now() > item.expiresAt) {
    return { label: 'Expired', cls: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]' };
  }
  if (item.maxScans != null && Number(item.usedScans || 0) >= Number(item.maxScans)) {
    return { label: 'Limit Reached', cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FCD34D]' };
  }
  return { label: 'Active', cls: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]' };
}

export default function AdminConsole() {
  const [loginMode, setLoginMode] = useState('account'); // 'account' | 'secret'
  const [identifierInput, setIdentifierInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [adminSecret, setAdminSecret] = useState(() => {
    try { return sessionStorage.getItem(ADMIN_SESSION_STORAGE) || ''; } catch { return ''; }
  });
  const [adminUser, setAdminUser] = useState(null);
  const [activeTab, setActiveTab] = useState('keys'); // 'keys' | 'users'
  const [usersList, setUsersList] = useState([]);
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ envKeysCount: 0, freeScansLimit: 10, backend: '' });
  const [search, setSearch] = useState('');

  const [label, setLabel] = useState('');
  const [daysValid, setDaysValid] = useState('30');
  const [maxScans, setMaxScans] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [lastCreated, setLastCreated] = useState(null);
  const [copiedId, setCopiedId] = useState('');

  const callEndpoint = async (path, action, payload = {}, overrideSecret = null) => {
    const activeSecret = overrideSecret ?? adminSecret;
    const token = getSavedAuthToken();
    const resp = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(activeSecret ? { 'X-Admin-Secret': activeSecret } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(data.error || `Request failed (${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    return data;
  };

  const apiCall = (action, payload = {}, overrideSecret = null) =>
    callEndpoint('/api/admin-keys', action, payload, overrideSecret);

  const loadList = async (overrideSecret = null) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiCall('list', {}, overrideSecret);
      setItems(Array.isArray(data.items) ? data.items : []);
      setMeta({ envKeysCount: data.envKeysCount || 0, freeScansLimit: data.freeScansLimit || 10, backend: data.backend || '' });
      setUnlocked(true);
      if (overrideSecret != null) {
        setAdminSecret(overrideSecret);
        try { sessionStorage.setItem(ADMIN_SESSION_STORAGE, overrideSecret); } catch {}
      }
      callEndpoint('/api/auth', 'list_users', {}, overrideSecret)
        .then((uRes) => setUsersList(Array.isArray(uRes.users) ? uRes.users : []))
        .catch(() => {});
    } catch (err) {
      setError(err.message);
      if (err.status === 401) {
        setUnlocked(false);
        setAdminSecret('');
        try { sessionStorage.removeItem(ADMIN_SESSION_STORAGE); } catch {}
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (adminSecret) {
      loadList(adminSecret);
      return;
    }
    fetchMe()
      .then(({ user }) => {
        if (user?.role === 'admin') {
          setAdminUser(user);
          loadList('');
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loginMode === 'secret') {
      if (!secretInput.trim()) return;
      loadList(secretInput.trim());
      return;
    }
    if (!identifierInput.trim() || !passwordInput) return;
    setBusy(true);
    setError('');
    try {
      const user = await loginAccount({ identifier: identifierInput.trim(), password: passwordInput });
      if (user?.role !== 'admin') {
        setError('This account does not have admin privileges.');
        setBusy(false);
        return;
      }
      setAdminUser(user);
      setPasswordInput('');
      await loadList('');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const handleToggleUserRole = async (u) => {
    setBusy(true);
    setError('');
    try {
      const nextRole = u.role === 'admin' ? 'user' : 'admin';
      const data = await callEndpoint('/api/auth', 'set_role', { userId: u.id, role: nextRole });
      if (data.user) {
        setUsersList((prev) => prev.map((x) => (x.id === u.id ? data.user : x)));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await apiCall('create', {
        label: label.trim(),
        daysValid: daysValid === 'unlimited' ? null : Number(daysValid),
        maxScans: maxScans.trim() ? Number(maxScans.trim()) : null,
        customCode: customCode.trim(),
      });
      if (data.item) {
        setLastCreated(data.item);
        const safeItem = { ...data.item };
        delete safeItem.code;
        setItems((prev) => [safeItem, ...prev]);
        setLabel('');
        setCustomCode('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (item) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiCall('toggle', { id: item.id, active: !item.active });
      if (data.item) {
        setItems((prev) => prev.map((x) => (x.id === item.id ? data.item : x)));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExtend = async (item, addDays = 30) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiCall('extend', { id: item.id, addDays });
      if (data.item) {
        setItems((prev) => prev.map((x) => (x.id === item.id ? data.item : x)));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete key for "${item.label}"? Customers using it will immediately revert to trial/blocked.`)) return;
    setBusy(true);
    setError('');
    try {
      await apiCall('delete', { id: item.id });
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      if (lastCreated?.id === item.id) setLastCreated(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (tag, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      setTimeout(() => setCopiedId((prev) => (prev === tag ? '' : prev)), 2000);
    } catch {
      // Clipboard fallback not needed
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        (it.label || '').toLowerCase().includes(q) ||
        (it.codeMasked || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const activeCount = useMemo(
    () => items.filter((it) => keyStatus(it).label === 'Active').length,
    [items]
  );

  if (!unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F1F5F9]">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-white border border-[#E2E8F0] rounded-3xl p-6 shadow-xl space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[#0F172A]">FormMitra Admin</h1>
              <p className="text-xs text-[#64748B]">Pro Access Key Console</p>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-semibold text-[#BE123C] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F1F5F9] p-1">
            {[
              ['account', 'Admin Account'],
              ['secret', 'Admin Secret'],
            ].map(([id, text]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setLoginMode(id); setError(''); }}
                className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  loginMode === id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                }`}
              >
                {text}
              </button>
            ))}
          </div>

          {loginMode === 'account' ? (
            <>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  Mobile Number or Email
                </label>
                <input
                  type="text"
                  value={identifierInput}
                  onChange={(e) => setIdentifierInput(e.target.value)}
                  placeholder="Admin mobile or email"
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  Password
                </label>
                <input
                  type="password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !identifierInput.trim() || !passwordInput}
                className="w-full py-2.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
              >
                {busy ? 'Verifying...' : 'Sign In'}
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  Admin Password
                </label>
                <input
                  type="password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Enter FM_ADMIN_SECRET"
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !secretInput.trim()}
                className="w-full py-2.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
              >
                {busy ? 'Verifying...' : 'Unlock Console'}
              </button>
            </>
          )}
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A]">FormMitra Admin Console</h1>
              <p className="text-xs text-[#64748B]">
                Live sync with {meta.backend === 'redis' ? 'Redis' : 'MongoDB Atlas'}
                {adminUser ? ` • Signed in as ${adminUser.name || adminUser.phone || adminUser.email}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadList()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-xs font-bold text-[#334155] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setUnlocked(false);
                setAdminSecret('');
                setSecretInput('');
                setAdminUser(null);
                try { sessionStorage.removeItem(ADMIN_SESSION_STORAGE); } catch {}
                if (adminUser) await logoutAccount().catch(() => {});
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFF1F2] hover:bg-[#FFE4E6] text-xs font-bold text-[#BE123C] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="inline-flex rounded-2xl bg-white border border-[#E2E8F0] p-1 shadow-xs">
          {[
            ['keys', 'Pro Keys', KeyRound],
            ['users', `Users (${usersList.length})`, Users],
          ].map(([id, text, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                activeTab === id ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{text}</span>
            </button>
          ))}
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3.5">
            <div className="text-[11px] font-bold uppercase text-[#64748B]">Active Keys</div>
            <div className="text-xl font-extrabold text-[#047857] mt-0.5">{activeCount}</div>
          </div>
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3.5">
            <div className="text-[11px] font-bold uppercase text-[#64748B]">Total Issued</div>
            <div className="text-xl font-extrabold text-[#0F172A] mt-0.5">{items.length}</div>
          </div>
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3.5">
            <div className="text-[11px] font-bold uppercase text-[#64748B]">Free Trial Cap</div>
            <div className="text-xl font-extrabold text-[#0284C7] mt-0.5">{meta.freeScansLimit} scans</div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-bold text-[#BE123C]">
            {error}
          </div>
        )}

        {activeTab === 'users' ? (
          <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Registered Users ({usersList.length})</h2>
            </div>
            {usersList.length === 0 ? (
              <div className="text-center py-8 text-xs text-[#64748B]">
                No user accounts registered yet.
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {usersList.map((u) => (
                  <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-[#0F172A]">{u.name || 'Unnamed User'}</span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                          u.role === 'admin'
                            ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]'
                        }`}>
                          {u.role === 'admin' ? 'Admin' : 'User'}
                        </span>
                      </div>
                      <div className="text-xs text-[#334155] font-mono">{u.phone || u.email || u.identifier}</div>
                      <div className="text-[11px] text-[#64748B]">
                        Joined: {formatDate(u.createdAt)} • Last login: {formatDate(u.lastLoginAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || (adminUser && adminUser.id === u.id)}
                      onClick={() => handleToggleUserRole(u)}
                      className="px-3 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#0F172A] disabled:opacity-40 cursor-pointer"
                    >
                      {u.role === 'admin' ? 'Demote to User' : 'Make Admin'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
        <>
        {/* Create Key Form */}
        <form onSubmit={handleCreate} className="bg-white border border-[#E2E8F0] rounded-3xl p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Plus className="w-4 h-4 text-[#0284C7]" />
            <span>Issue New Pro Access Key</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">Customer / Cafe Label</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Sharma CSC"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">Validity</label>
              <select
                value={daysValid}
                onChange={(e) => setDaysValid(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
              >
                <option value="30">30 Days (1 Month)</option>
                <option value="90">90 Days (3 Months)</option>
                <option value="365">365 Days (1 Year)</option>
                <option value="unlimited">Unlimited</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">Scan Limit (optional)</label>
              <input
                type="number"
                min="1"
                value={maxScans}
                onChange={(e) => setMaxScans(e.target.value)}
                placeholder="Blank = Unlimited"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">Custom Key (optional)</label>
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="Auto-generate"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Key Now</span>
            </button>
          </div>
        </form>

        {/* Newly Created Copy Card */}
        {lastCreated && (
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#047857]">
                <ShieldCheck className="w-4 h-4" />
                <span>Key Ready & Active Instantly ({lastCreated.label})</span>
              </div>
              <div className="font-mono text-sm sm:text-base font-extrabold text-[#0F172A]">{lastCreated.code}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText(`new-${lastCreated.id}`, lastCreated.code)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#A7F3D0] text-xs font-bold text-[#047857] cursor-pointer"
              >
                {copiedId === `new-${lastCreated.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === `new-${lastCreated.id}` ? 'Copied' : 'Copy Key'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `wa-${lastCreated.id}`,
                    `FormMitra Pro Activated\nKey: ${lastCreated.code}\nValidity: ${formatDate(lastCreated.expiresAt)}\n\nOpen FormMitra -> Pro Plan -> Enter Access Key and paste this code.`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer"
              >
                {copiedId === `wa-${lastCreated.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === `wa-${lastCreated.id}` ? 'Message Copied' : 'Copy WhatsApp Message'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Existing Keys List */}
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#0F172A]">Issued Keys ({filteredItems.length})</h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer or key..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD5E1] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
              />
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4 text-center">No dynamic Redis keys issued yet.</p>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((it) => {
                const st = keyStatus(it);
                return (
                  <div
                    key={it.id}
                    className="border border-[#E2E8F0] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-[#0F172A]">{it.label || 'Cafe User'}</span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="font-mono text-xs font-bold text-[#334155] break-all">{it.codeMasked || '••••••••'}</div>
                      <div className="text-[11px] text-[#64748B]">
                        Scans: {it.usedScans || 0}{it.maxScans != null ? ` / ${it.maxScans}` : ' (Unlimited)'} • Expires: {formatDate(it.expiresAt)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleExtend(it, 30)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#0284C7] cursor-pointer"
                      >
                        <CalendarPlus className="w-3 h-3" />
                        <span>+30d</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggle(it)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#475569] cursor-pointer"
                      >
                        {it.active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        <span>{it.active ? 'Pause' : 'Resume'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(it)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[11px] font-bold text-[#BE123C] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
