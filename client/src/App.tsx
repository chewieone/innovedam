import type { HealthResponse } from '@innovedam/shared';
import { Building2, Lock, LogOut, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthView } from './components/auth/AuthView';
import { CreateCompanyView } from './components/company/CreateCompanyView';
import { OrgHierarchyView } from './components/hierarchy/OrgHierarchyView';
import { Badge } from './components/ui/Badge';
import { Button } from './components/ui/Button';
import { Card } from './components/ui/Card';
import { FormErrorBanner } from './components/ui/FormField';
import { api, type AuthMeDto } from './lib/api';
import { extractApiError } from './lib/validation';

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [me, setMe] = useState<AuthMeDto | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [showCreateCompany, setShowCreateCompany] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const loadSession = useCallback(async (preferredCompanyId?: string) => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const profile = await api.getMe();
      setMe(profile);
      if (profile && profile.memberships.length > 0) {
        setSelectedCompanyId((prev) => {
          const candidate = preferredCompanyId ?? prev;
          if (
            candidate &&
            profile.memberships.some((m) => m.company.id === candidate)
          ) {
            return candidate;
          }
          return profile.memberships[0].company.id;
        });
        setShowCreateCompany(false);
      } else {
        setSelectedCompanyId(null);
        setShowCreateCompany(false);
      }
    } catch (err) {
      setSessionError(extractApiError(err).message);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : 'Unable to reach API');
        }
      });

    void loadSession();
    return () => {
      active = false;
    };
  }, [loadSession]);

  const activeMembership = useMemo(() => {
    if (!me || me.memberships.length === 0) return null;
    return (
      me.memberships.find((m) => m.company.id === selectedCompanyId) ??
      me.memberships[0]
    );
  }, [me, selectedCompanyId]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await api.logout();
      setMe(null);
      setSelectedCompanyId(null);
      setShowCreateCompany(false);
    } catch (err) {
      setSessionError(extractApiError(err).message);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-blue-700 text-white">
              <Building2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-950">
                PS-02 · The Ripple Effect
              </h1>
              <p className="text-xs text-slate-600">
                Company Hierarchy &amp; Decision Impact Workspace
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {health ? (
              <Badge variant={health.status === 'ok' ? 'open' : 'confidential'}>
                API: {health.status} · DB: {health.database}
              </Badge>
            ) : healthError ? (
              <Badge variant="reversed">API offline ({healthError})</Badge>
            ) : (
              <Badge variant="neutral">Checking API...</Badge>
            )}

            {me && (
              <>
                {me.memberships.length > 0 && (
                  <select
                    aria-label="Select active company workspace"
                    value={activeMembership?.company.id ?? ''}
                    onChange={(e) => {
                      setSelectedCompanyId(e.target.value);
                      setShowCreateCompany(false);
                    }}
                    className="min-h-9 rounded-lg border border-slate-400 bg-white px-2.5 text-xs font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    {me.memberships.map((m) => (
                      <option key={m.company.id} value={m.company.id}>
                        {m.company.name}
                      </option>
                    ))}
                  </select>
                )}

                {me.memberships.length > 0 && !showCreateCompany && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowCreateCompany(true)}
                    className="ps-2.5 pe-3"
                  >
                    <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    <span>New Company</span>
                  </Button>
                )}

                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                  <span className="font-medium text-slate-900">{me.fullName}</span>
                  {activeMembership?.isAdmin && <Badge variant="primary">Admin</Badge>}
                  {activeMembership?.employee && (
                    <Badge
                      variant={
                        activeMembership.employee.clearance === 'Confidential'
                          ? 'confidential'
                          : 'neutral'
                      }
                    >
                      {activeMembership.employee.clearance === 'Confidential' && (
                        <Lock className="size-3" strokeWidth={2} aria-hidden="true" />
                      )}
                      <span>{activeMembership.employee.clearance}</span>
                    </Badge>
                  )}
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleSignOut()}
                  loading={signingOut}
                  loadingLabel="Signing out..."
                  className="ps-3.5 pe-3"
                >
                  <span>Sign Out</span>
                  <LogOut className="size-3.5" strokeWidth={2} aria-hidden="true" />
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {sessionError && (
          <div className="mb-6">
            <FormErrorBanner title="Session check failed" message={sessionError} />
          </div>
        )}

        {sessionLoading ? (
          <div className="mx-auto max-w-md py-12">
            <Card title="Checking session...">
              <div className="space-y-3">
                <div className="h-10 rounded-lg bg-slate-100 motion-safe:animate-pulse" />
                <div className="h-10 rounded-lg bg-slate-100 motion-safe:animate-pulse" />
              </div>
            </Card>
          </div>
        ) : !me ? (
          <AuthView onAuthenticated={() => loadSession()} />
        ) : showCreateCompany || me.memberships.length === 0 ? (
          <CreateCompanyView
            userFullName={me.fullName}
            hasExistingCompany={me.memberships.length > 0}
            onCancel={() => setShowCreateCompany(false)}
            onCreated={(companyId) => loadSession(companyId)}
          />
        ) : activeMembership ? (
          <OrgHierarchyView key={activeMembership.company.id} membership={activeMembership} />
        ) : null}
      </main>
    </div>
  );
}

export default App;
