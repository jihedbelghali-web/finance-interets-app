import { useState } from 'react';
import { Landmark, Loader2, Lock, Mail } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type AuthMode = 'login' | 'signup';

function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) {
    return 'Adresse e-mail ou mot de passe incorrect.';
  }
  if (m.includes('user already registered') || m.includes('already been registered')) {
    return 'Un compte existe déjà avec cette adresse e-mail.';
  }
  if (m.includes('password should be at least') || m.includes('weak_password')) {
    return 'Le mot de passe doit contenir au moins 6 caractères.';
  }
  if (m.includes('email not confirmed')) {
    return 'Veuillez confirmer votre adresse e-mail avant de vous connecter.';
  }
  if (m.includes('invalid email') || m.includes('unable to validate email')) {
    return 'Adresse e-mail invalide.';
  }
  if (m.includes('rate limit') || m.includes('too many requests')) {
    return 'Trop de tentatives. Veuillez réessayer dans quelques instants.';
  }
  return message;
}

export default function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (!isSupabaseConfigured) {
      setError('Configuration Supabase manquante (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (err) setError(translateAuthError(err.message));
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });
        if (err) {
          setError(translateAuthError(err.message));
        } else if (!data.session) {
          setInfo(
            'Compte créé avec succès ! Vérifiez votre boîte e-mail pour confirmer votre adresse, puis connectez-vous.'
          );
          setMode('login');
        }
      }
    } catch {
      setError('Erreur réseau lors de la connexion au serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* En-tête bancaire */}
        <div className="bg-[#0d1f3c] px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">COMPTE COURANT</h1>
              <p className="text-[11px] font-medium tracking-wider text-sky-300/90 uppercase">
                Espace Bancaire • Dinar Tunisien (DT)
              </p>
            </div>
          </div>
        </div>

        {/* Onglets Se connecter / Créer un compte */}
        <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setInfo('');
            }}
            className={`cursor-pointer rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'login'
                ? 'bg-white text-[#0d1f3c] shadow-xs ring-1 ring-slate-200'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Se connecter
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
              setInfo('');
            }}
            className={`cursor-pointer rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'signup'
                ? 'bg-white text-[#0d1f3c] shadow-xs ring-1 ring-slate-200'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Créer un compte
          </button>
        </div>

        {/* Formulaire */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6 text-xs">
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">Adresse e-mail</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                autoComplete="email"
                placeholder="nom@exemple.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-xs text-slate-900 focus:border-[#0d1f3c] focus:ring-2 focus:ring-[#0d1f3c]/15 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">Mot de passe</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-xs text-slate-900 focus:border-[#0d1f3c] focus:ring-2 focus:ring-[#0d1f3c]/15 focus:outline-none"
              />
            </div>
            {mode === 'signup' && (
              <p className="mt-1 text-[11px] text-slate-400">Minimum 6 caractères.</p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700"
            >
              {error}
            </div>
          )}

          {info && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800"
            >
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0d1f3c] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#16305a] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? 'Se connecter' : 'Créer un compte'}
          </button>

          <p className="pt-1 text-center text-[11px] text-slate-400">
            Vos clients et calculs sont synchronisés automatiquement entre votre PC et votre mobile.
          </p>
        </form>
      </div>
    </div>
  );
}
