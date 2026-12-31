import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '../components/layout/AppShell';
import { apiClient } from '../lib/axios';
import { extractApiErrorMessage } from './auth/services/authApi';
import { AuthLayout } from './auth/components/AuthLayout';
import { useAuth } from './auth/context/AuthContext';
type Profile = {
  email: string;
  name: string;
  password: boolean;
  mail: boolean;
  google: boolean;
  linked: boolean;
  emailVerified: boolean;
  incidentMail: boolean;
  investigationMail: boolean;
  sessions: { sessionFamilyId: string; current: boolean; createdAt: string; expiresAt: string }[];
};
const base = '/auth/account';
const field = (name: string, label: string, type = 'password') => (
  <label className="block">
    {label}
    <input
      className="field mt-1"
      name={name}
      required
      type={type}
      minLength={type === 'password' ? 8 : 1}
      autoComplete={
        type === 'email' ? 'email' : name === 'current' ? 'current-password' : 'new-password'
      }
    />
  </label>
);
export default function Account() {
  const { pathname, hash } = useLocation();
  const { logout, isAuthenticated } = useAuth();
  const cache = useQueryClient();
  const [message, set] = useState('');
  const account = pathname === '/account';
  const profile = useQuery({
    queryKey: ['account'],
    queryFn: async () => (await apiClient.get(base)).data.data as Profile,
    enabled: account,
    retry: false,
  });
  const p = profile.data;
  const action = useMutation({
    mutationFn: async ({ path, data }: { path: string; data: object }) => {
      if (path === '/google') {
        const result = await apiClient.get('/auth/google/link');
        window.location.assign(result.data.data.authorizationUrl);
        return;
      }
      if (path.startsWith('/sessions/')) await apiClient.delete(base + path);
      else if (!path) await apiClient.patch(base, data);
      else await apiClient.post(base + path, data);
      if (path === '/password' || path === '/reset') {
        if (isAuthenticated) await logout().catch(() => undefined);
        window.location.replace('/login');
        return;
      }
      if (path === '/verify') {
        window.location.replace('/account');
        return;
      }
      set(
        path === '/forgot'
          ? 'If eligible, your address will receive a reset link.'
          : path === '/send'
            ? 'Verification email queued.'
            : 'Saved changes.',
      );
      await cache.invalidateQueries({ queryKey: ['account'] });
    },
    onError: (e) => set(extractApiErrorMessage(e, 'Action unavailable. Try again.')),
  });
  function send(path: string, data: object = {}) {
    set('');
    action.mutate({ path, data });
  }
  const info = (
    <p aria-live="polite" className="text-sm text-emerald-200">
      {action.isPending ? 'Working…' : message}
    </p>
  );
  if (!account) {
    const verify = pathname === '/verify',
      forgot = pathname === '/forgot';
    return (
      <AuthLayout
        title={verify ? 'Verify your email' : forgot ? 'Recover account' : 'Reset password'}
        subtitle={
          verify
            ? 'Confirm this email belongs to your signed-in account.'
            : forgot
              ? 'Enter your account email to request a one-time link.'
              : 'Changing your password signs out all devices.'
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            send(pathname, {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              ...(!forgot ? { token: hash.slice(1) } : {}),
            });
          }}
        >
          {forgot
            ? field('email', 'Account email', 'email')
            : !verify && field('password', 'New password')}
          <button disabled={action.isPending} className="primary">
            {verify ? 'Confirm email' : forgot ? 'Send reset link' : 'Reset password'}
          </button>
          {info}
          <Link className="block text-sm underline" to={verify ? '/account' : '/login'}>
            Go back
          </Link>
        </form>
      </AuthLayout>
    );
  }
  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Account settings</h1>
      {info}
      {profile.error ? (
        <p role="alert">{extractApiErrorMessage(profile.error)}</p>
      ) : !p ? (
        <p>Loading profile…</p>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-2">
          <section className="panel space-y-4">
            <h2 className="font-semibold">Profile and email</h2>
            <p>
              {p.email} · {p.emailVerified ? 'Verified' : 'Unverified'}
            </p>
            {!p.mail ? (
              <p>Transactional email unavailable. Ask your operator to configure SMTP.</p>
            ) : (
              !p.emailVerified && (
                <button className="secondary" onClick={() => send('/send')}>
                  Send verification email
                </button>
              )
            )}
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                send('', {
                  name: f.get('name'),
                  incidentMail: f.has('incident'),
                  investigationMail: f.has('investigation'),
                });
              }}
            >
              <label>
                Display name
                <input
                  name="name"
                  className="field"
                  required
                  minLength={2}
                  maxLength={120}
                  defaultValue={p.name}
                />
              </label>
              <p className="text-sm text-slate-400">
                Email notifications require a verified address and SMTP.
              </p>
              <label className="block">
                <input type="checkbox" name="incident" defaultChecked={p.incidentMail} /> Incident
                email
              </label>
              <label className="block">
                <input type="checkbox" name="investigation" defaultChecked={p.investigationMail} />{' '}
                Investigation email
              </label>
              <button className="primary" disabled={action.isPending}>
                Save profile
              </button>
            </form>
          </section>
          <section className="panel space-y-4">
            <h2 className="font-semibold">Sign-in methods</h2>
            {p.password && (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  send('/password', Object.fromEntries(new FormData(e.currentTarget)));
                  e.currentTarget.reset();
                }}
              >
                {field('current', 'Current password')}
                {field('password', 'New password')}
                <button className="secondary">Change password and sign out</button>
              </form>
            )}
            {p.linked ? (
              p.password ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (confirm('Unlink Google sign-in?'))
                      send('/unlink', Object.fromEntries(new FormData(e.currentTarget)));
                    e.currentTarget.reset();
                  }}
                >
                  {field('current', 'Password to unlink Google')}
                  <button className="secondary">Unlink Google</button>
                </form>
              ) : (
                <p>Google is your only sign-in method.</p>
              )
            ) : p.google ? (
              <button className="secondary" onClick={() => send('/google')}>
                Link Google
              </button>
            ) : (
              <p>Google sign-in is not configured.</p>
            )}
          </section>
          <section className="panel space-y-4 md:col-span-2">
            <h2 className="font-semibold">Active sessions</h2>
            {p.sessions.map((s) => (
              <div
                key={s.sessionFamilyId}
                className="flex items-center justify-between gap-2 border-t border-slate-800 py-2 text-sm"
              >
                <span>
                  {s.current ? 'This session' : 'Other session'} · refreshed{' '}
                  {new Date(s.createdAt).toLocaleString()} · expires{' '}
                  {new Date(s.expiresAt).toLocaleDateString()}
                </span>
                {!s.current && (
                  <button
                    className="secondary"
                    onClick={() =>
                      confirm('Sign out this session?') && send('/sessions/' + s.sessionFamilyId)
                    }
                  >
                    Revoke session
                  </button>
                )}
              </div>
            ))}
          </section>
        </div>
      )}
    </AppShell>
  );
}
