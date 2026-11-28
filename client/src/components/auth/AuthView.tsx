import { ArrowRight, Lock, ShieldCheck, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LoginRequestSchema, RegisterRequestSchema } from '@innovedam/shared';
import { api } from '../../lib/api';
import { extractApiError, validateForm, type ParsedValidationError } from '../../lib/validation';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { FormErrorBanner, TextField } from '../ui/FormField';

type AuthMode = 'register' | 'login';

export function AuthView({
  onAuthenticated
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<AuthMode>('register');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<ParsedValidationError | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const schema = mode === 'register' ? RegisterRequestSchema : LoginRequestSchema;
    const rawPayload =
      mode === 'register'
        ? { fullName: fullName.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

    const validated = validateForm(schema, rawPayload);
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await api.register(validated.data as { email: string; password: string; fullName: string });
      } else {
        await api.login(validated.data as { email: string; password: string });
      }
      await onAuthenticated();
    } catch (err) {
      setFormError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl items-start gap-8 py-4 lg:grid-cols-12 lg:py-8">
      <div className="space-y-6 lg:col-span-6">
        <div className="stage-enter space-y-3">
          <Badge variant="primary">Company-Wide Decision Impact &amp; Org Hierarchy</Badge>
          <h2 className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
            Map every team, role, and reporting line from day one.
          </h2>
        </div>

        <p className="stage-enter stage-enter-delay-1 text-base leading-relaxed text-slate-600">
          Create your account to launch a company workspace, structure reporting lines across
          departments, and preserve clear decision context protected by clearance.
        </p>

        <div className="stage-enter stage-enter-delay-2 grid gap-3 sm:grid-cols-2">
          <div className="surface-elevated rounded-xl bg-white p-4">
            <Users className="mb-2 size-5 text-blue-700" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">In-App Hierarchy</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Add employees across any team, set reporting managers, and inspect the live org graph.
            </p>
          </div>
          <div className="surface-elevated rounded-xl bg-white p-4">
            <ShieldCheck className="mb-2 size-5 text-emerald-700" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">Clearance-Safe Session</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Authenticated with HttpOnly session cookies and server-enforced clearance checks.
            </p>
          </div>
        </div>
      </div>

      <div className="stage-enter stage-enter-delay-1 lg:col-span-6">
        <Card
          title={mode === 'register' ? 'Create your account' : 'Sign in to your account'}
          subtitle={
            mode === 'register'
              ? 'Step 1 of 3 — Register to create your company and org hierarchy.'
              : 'Access your company hierarchy and employee directory.'
          }
        >
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`min-h-10 cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                mode === 'register'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`min-h-10 cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                mode === 'login'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {formError && (
              <FormErrorBanner
                title={mode === 'register' ? 'Registration failed' : 'Sign-in failed'}
                message={formError.message}
                details={formError.details}
              />
            )}

            {mode === 'register' && (
              <TextField
                label="Full Name"
                name="fullName"
                autoComplete="name"
                required
                requiredMark
                placeholder="e.g. Asha Menon"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                error={formError?.fieldErrors.fullName}
              />
            )}

            <TextField
              label="Work Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              requiredMark
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={formError?.fieldErrors.email}
            />

            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              requiredMark
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
              hint={
                mode === 'register'
                  ? 'Use at least 8 characters. Session is stored in an HttpOnly cookie.'
                  : undefined
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={formError?.fieldErrors.password}
            />

            <div className="pt-1">
              <Button
                type="submit"
                loading={submitting}
                loadingLabel={mode === 'register' ? 'Creating account...' : 'Signing in...'}
                className="w-full ps-4 pe-3.5"
              >
                <span>{mode === 'register' ? 'Create Account' : 'Sign In'}</span>
                <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center justify-center gap-1.5 pt-1 text-xs text-slate-600">
              <Lock className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Cookies required · No local token storage</span>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
