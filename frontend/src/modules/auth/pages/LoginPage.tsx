import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AuthLayout } from '../components/AuthLayout';
import { GoogleOAuthButton } from '../components/GoogleOAuthButton';
import { useAuth } from '../context/AuthContext';
import { extractApiErrorMessage } from '../services/authApi';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  OAUTH_CANCELLED: 'Google sign-in was cancelled.',
  OAUTH_STATE_MISSING: 'Your Google sign-in session was missing. Please try again.',
  OAUTH_STATE_EXPIRED: 'Your Google sign-in session expired. Please try again.',
  OAUTH_STATE_INVALID: 'Your Google sign-in session was invalid. Please try again.',
  OAUTH_STATE_MISMATCH: 'Your Google sign-in session could not be verified. Please try again.',
  OAUTH_STATE_REUSED: 'This Google sign-in link has already been used. Please try again.',
  OAUTH_EMAIL_NOT_VERIFIED: 'Your Google email address must be verified before signing in.',
  OAUTH_ACCOUNT_LINK_REQUIRED:
    'An account with this email already exists. Sign in with your password first, then link Google from account settings.',
  OAUTH_NOT_CONFIGURED: 'Google sign-in is not configured on this server.',
};

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);

  const oauthErrorCode = searchParams.get('oauth_error');
  const oauthErrorMessage = oauthErrorCode
    ? (OAUTH_ERROR_MESSAGES[oauthErrorCode] ??
      'Unable to complete Google sign-in. Please try again.')
    : null;

  const rawFrom = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  const from =
    rawFrom && rawFrom.startsWith('/') && !rawFrom.startsWith('//') ? rawFrom : '/dashboard';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      await login(values);
      const hash = (location.state as { from?: { hash?: string } } | null)?.from?.hash;
      navigate(from === '/verify' && hash ? from + hash : from, { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Unable to sign in'));
    }
  }

  const displayedError = serverError ?? oauthErrorMessage;

  return (
    <AuthLayout
      title="Sign in to PulseOps"
      subtitle="Monitor your APIs, track incidents, and investigate root causes."
    >
      <div className="space-y-4">
        <GoogleOAuthButton />
        <Link className="block mt-4 text-sm text-emerald-300" to="/forgot">
          Forgot password?
        </Link>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-800" />
          <span className="mx-3 text-xs uppercase text-slate-500">or</span>
          <div className="flex-grow border-t border-slate-800" />
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4" noValidate>
        {displayedError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300"
          >
            {displayedError}
          </div>
        )}

        <div>
          <label htmlFor="login-email" className="block text-sm font-medium text-slate-300">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            {...register('email')}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            placeholder="you@company.com"
          />
          {errors.email && <p className="mt-1 text-xs text-rose-400">{errors.email.message}</p>}
        </div>

        <div>
          <label htmlFor="login-password" className="block text-sm font-medium text-slate-300">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            {...register('password')}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            placeholder="••••••••"
          />
          {errors.password && (
            <p className="mt-1 text-xs text-rose-400">{errors.password.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-400">
        New to PulseOps?{' '}
        <Link to="/register" className="font-medium text-emerald-400 hover:text-emerald-300">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
