import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { resetUserPassword, signInWithEmail, signInWithGoogle } from '../lib/firebase.ts';

interface AuthViewProps {
  onSuccess: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({ onSuccess }) => {
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in could not be completed. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await signInWithEmail(email.trim(), password);
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid credentials or Email/Password sign-in not enabled. Use Google Sign-In.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!email.trim()) {
      setError('Enter your corporate email address.');
      return;
    }
    setLoading(true);
    try {
      await resetUserPassword(email.trim());
      setMessage(`Password recovery instructions sent to ${email.trim()}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send password reset email.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-[#070D1A]">
      {/* Left Architectural Navy Panel */}
      <div className="lg:col-span-6 bg-[#0A1628] text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <svg
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect width="32" height="32" rx="6" fill="#1D4ED8" />
              <path d="M9 10H23V13H12.5V15.5H20.5V18.5H12.5V23H9V10Z" fill="#FFFFFF" />
            </svg>
            <span className="font-display text-xl font-bold tracking-tight">FINCORE</span>
          </div>

          <div className="mt-14 max-w-lg">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-tight text-balance">
              Enterprise Treasury, Debt Control & Multi-Currency Ledger.
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
              Centralized PostgreSQL financial accounting for USD and UZS operations, automated deadline tracking, partial debt settlements, and role-governed audit reporting.
            </p>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs text-slate-300">
          <div>
            <p className="font-semibold text-white">Historical FX Integrity</p>
            <p className="mt-1 text-slate-400">
              Every invoice and payment permanently locks its transaction-date exchange rate.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white">Five-Tier RBAC Governance</p>
            <p className="mt-1 text-slate-400">
              Super Admin, Director, Accountant, Manager, and Employee access controls.
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Card */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
            <ShieldCheck className="w-4 h-4 text-[#0F294A] dark:text-blue-400" />
            <span>Authenticated Enterprise Session</span>
          </div>

          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            {mode === 'signin' ? 'Sign in to FINCORE' : 'Recover Account Password'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {mode === 'signin'
              ? 'Use your corporate Google account or registered enterprise credentials.'
              : 'Enter your registered email to receive a password recovery link.'}
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {message && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
              {message}
            </div>
          )}

          {mode === 'signin' ? (
            <div className="mt-6 space-y-5">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                {loading ? 'Verifying Session...' : 'Continue with Google'}
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
                <span className="px-3 bg-white dark:bg-slate-900 text-[11px] text-slate-400 whitespace-nowrap">
                  or corporate email
                </span>
                <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
              </div>

              <form onSubmit={handleEmailSignIn} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.uz"
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError('');
                        setMessage('');
                      }}
                      className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Sign In with Email
                </button>
              </form>
            </div>
          ) : (
            <form onSubmit={handlePasswordReset} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Registered Corporate Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.uz"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#0A192F] hover:bg-[#112748] dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                {loading ? 'Sending...' : 'Send Recovery Email'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setMessage('');
                }}
                className="w-full py-2 text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
