import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { FiLock, FiPhone, FiMail, FiAlertCircle, FiGift, FiX, FiCheck } from '../icons/fi';
import * as api from '../services/api';
import useStore from '../store/useStore';
import { validatePhone } from '../utils/validators';

// Compact login / register popup — phone (or email) + password.
// Opened with useStore().openAuth('login' | 'register', { redirectTo, referralCode });
// the /login and /register routes open it too (AuthRoute in App.jsx), so old
// links and referral links (/register?ref=CODE) keep working.
// Usernames aren't asked for: the server generates a random 11-character one.

const inputCls =
  'w-full h-11 rounded-xl border border-white/10 bg-dark-800 pl-10 pr-3 text-[15px] text-white placeholder:text-gray-500 outline-none transition focus:border-accent/60 focus:ring-2 focus:ring-accent/20';

function IconInput({ icon: Icon, ...props }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
      <input className={inputCls} {...props} />
    </div>
  );
}

function PhoneInput({ value, onChange, autoFocus }) {
  return (
    <IconInput
      icon={FiPhone}
      type="tel"
      name="phone"
      inputMode="numeric"
      autoComplete="tel"
      value={value}
      maxLength={11}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 11))}
      placeholder="Phone number"
      aria-label="Phone number"
      autoFocus={autoFocus}
    />
  );
}

function AuthForm({ mode, initialReferral, onSuccess }) {
  const isLogin = mode === 'login';
  const { login } = useStore();
  const [method, setMethod] = useState('phone'); // 'phone' | 'email'
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferral || '');
  const [showReferral, setShowReferral] = useState(!!initialReferral);
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');


  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const usingEmail = method === 'email';
    if (!(usingEmail ? email.trim() : phone) || !password) {
      setError(`Please enter your ${usingEmail ? 'email' : 'phone number'} and password`);
      return;
    }
    if (usingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Invalid email address');
      return;
    }
    if (!isLogin && password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (!isLogin && !agreed) {
      setError('Please accept the Terms of Service and Privacy Policy');
      return;
    }

    let contact;
    if (usingEmail) {
      contact = { email: email.trim().toLowerCase() };
    } else {
      const result = validatePhone(phone);
      if (!isLogin && !result.valid) {
        setError('Invalid phone number');
        return;
      }
      contact = { phone: result.valid ? result.phone : phone };
    }

    setLoading(true);
    try {
      const response = isLogin
        ? await api.login({ ...contact, password })
        : await api.register({ ...contact, password, referralCode: referralCode.trim() || undefined });
      if (response.data.success) {
        login(response.data.data.token, response.data.data.user);
        toast.success(isLogin ? 'Welcome back!' : 'Account created successfully!');
        onSuccess();
      }
    } catch (err) {
      const msg = err.response?.data?.message || (isLogin ? 'Login failed' : 'Registration failed');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* Phone / Email switch */}
      <div role="tablist" aria-label="Sign in with" className="grid grid-cols-2 gap-1 rounded-xl bg-dark-800 p-1">
        {[
          { id: 'phone', label: 'Phone', icon: FiPhone },
          { id: 'email', label: 'Email', icon: FiMail },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={method === m.id}
            onClick={() => { setMethod(m.id); setError(''); }}
            className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
              method === m.id ? 'bg-dark-400 text-white shadow-sm' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            <m.icon className="h-3.5 w-3.5" />
            {m.label}
          </button>
        ))}
      </div>

      {method === 'phone' ? (
        <PhoneInput value={phone} onChange={setPhone} autoFocus />
      ) : (
        <IconInput
          icon={FiMail}
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          aria-label="Email address"
          autoFocus
        />
      )}
      <IconInput
        icon={FiLock}
        type="password"
        name="password"
        autoComplete={isLogin ? 'current-password' : 'new-password'}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={isLogin ? 'Password' : 'Password (min 6 characters)'}
        aria-label="Password"
      />

      {!isLogin && (
        showReferral ? (
          <IconInput
            icon={FiGift}
            type="text"
            name="referralCode"
            value={referralCode}
            onChange={(e) => setReferralCode(e.target.value)}
            placeholder="Referral code"
            aria-label="Referral code"
            autoFocus={!initialReferral}
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowReferral(true)}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-accent hover:underline"
          >
            <FiGift className="h-3.5 w-3.5" /> Have a referral code?
          </button>
        )
      )}

      {!isLogin && (
        <label className="group flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-gray-400 select-none">
          {/* Native checkbox kept for keyboard/screen readers, visually replaced by the box below */}
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              if (e.target.checked && error.startsWith('Please accept')) setError('');
            }}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 ${
              agreed
                ? 'border-accent bg-accent shadow-[0_0_0_3px_rgba(34,197,94,0.15)]'
                : `bg-dark-800 group-hover:border-white/40 ${error.startsWith('Please accept') ? 'border-red-400/70' : 'border-white/20'}`
            }`}
          >
            <FiCheck
              strokeWidth={3.5}
              className={`h-3 w-3 text-dark-900 transition-transform duration-150 ${agreed ? 'scale-100' : 'scale-0'}`}
            />
          </span>
          <span>
            I am 18+ and agree to the{' '}
            {/* New tab so the half-filled form isn't lost */}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent hover:underline">
              Terms of Service
            </a>{' '}
            and{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent hover:underline">
              Privacy Policy
            </a>
          </span>
        </label>
      )}

      {error && (
        <p className="flex items-center gap-1.5 text-[13px] text-red-400">
          <FiAlertCircle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[15px] font-bold text-dark-900 transition hover:brightness-110 disabled:opacity-60"
      >
        {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-dark-900 border-t-transparent" />}
        {loading ? (isLogin ? 'Signing in…' : 'Creating account…') : isLogin ? 'Sign in' : 'Create account'}
      </button>
    </form>
  );
}

export default function AuthModal() {
  const { authModal, authOptions, closeAuth, isAuthenticated } = useStore();
  const navigate = useNavigate();
  const open = !!authModal && !isAuthenticated;

  // Close with Escape; lock page scroll while open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeAuth(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, closeAuth]);

  const handleSuccess = () => {
    const to = authOptions.redirectTo;
    closeAuth();
    if (to) navigate(to, { replace: true });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
          onClick={closeAuth}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={authModal === 'login' ? 'Sign in' : 'Register'}
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 32 }}
            transition={{ type: 'spring', damping: 30, stiffness: 340 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl border border-white/10 bg-dark-600 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl shadow-black/50 sm:rounded-3xl sm:p-5"
          >
            {/* Title + close. The mode comes from the button the user clicked. */}
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">{authModal === 'login' ? 'Sign in' : 'Create account'}</h2>
                <p className="text-[13px] text-gray-400">
                  {authModal === 'login' ? 'Welcome back to NGO Club' : 'Join NGO Club in seconds'}
                </p>
              </div>
              <button
                onClick={closeAuth}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-400 hover:bg-white/5 hover:text-white"
              >
                <FiX className="h-5 w-5" />
              </button>
            </div>

            <AuthForm
              key={authModal}
              mode={authModal}
              initialReferral={authOptions.referralCode}
              onSuccess={handleSuccess}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
