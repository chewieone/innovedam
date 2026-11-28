import { ArrowLeft, ArrowRight, Building2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CreateCompanySchema, type Clearance } from '@innovedam/shared';
import { api } from '../../lib/api';
import { extractApiError, validateForm, type ParsedValidationError } from '../../lib/validation';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { FormErrorBanner, SelectField, TextField } from '../ui/FormField';

export function CreateCompanyView({
  userFullName,
  hasExistingCompany,
  onCancel,
  onCreated
}: {
  userFullName: string;
  hasExistingCompany: boolean;
  onCancel?: () => void;
  onCreated: (companyId: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [adminTeam, setAdminTeam] = useState('Leadership');
  const [adminClearance, setAdminClearance] = useState<Clearance>('Confidential');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<ParsedValidationError | null>(null);

  const previewSlug = (slug.trim() || name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const payload = {
      name: name.trim(),
      ...(slug.trim() ? { slug: slug.trim().toLowerCase() } : {}),
      ...(adminTeam.trim() ? { adminTeam: adminTeam.trim() } : {}),
      adminClearance
    };

    const validated = validateForm(CreateCompanySchema, payload);
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createCompany(validated.data);
      await onCreated(created.company.id);
    } catch (err) {
      setFormError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl py-4 lg:py-8">
      <div className="stage-enter mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Badge variant="primary">Step 2 — Company Setup</Badge>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            Create a company workspace
          </h2>
          <p className="text-sm text-slate-600">
            Signed in as <span className="font-medium text-slate-900">{userFullName}</span>. Creating a
            company provisions you as Admin (`ADMIN-01`) so you can build the employee hierarchy.
          </p>
        </div>

        {hasExistingCompany && onCancel && (
          <Button variant="secondary" size="sm" onClick={onCancel} className="ps-3.5 pe-4">
            <ArrowLeft className="size-4" strokeWidth={2} aria-hidden="true" />
            <span>Back to Hierarchy</span>
          </Button>
        )}
      </div>

      <div className="stage-enter stage-enter-delay-1">
        <Card
          title="Company Details"
          subtitle="You can add employees across any department and edit reporting lines immediately after creation."
          actions={
            <div className="flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-700">
              <Building2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
          }
        >
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {formError && (
              <FormErrorBanner
                title="Could not create company"
                message={formError.message}
                details={formError.details}
              />
            )}

            <TextField
              label="Company Name"
              name="name"
              required
              requiredMark
              placeholder="e.g. Northstar Systems"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={formError?.fieldErrors.name}
            />

            <TextField
              label="Company Slug (Optional)"
              name="slug"
              placeholder={previewSlug || 'e.g. northstar-systems'}
              hint={
                previewSlug
                  ? `Workspace identifier: ${previewSlug} (lowercase letters, numbers, hyphens)`
                  : 'Leave blank to generate automatically from company name.'
              }
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              error={formError?.fieldErrors.slug}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Your Admin Team"
                name="adminTeam"
                placeholder="Leadership"
                hint="Default department for your top-level ADMIN-01 profile."
                value={adminTeam}
                onChange={(e) => setAdminTeam(e.target.value)}
                error={formError?.fieldErrors.adminTeam}
              />

              <SelectField
                label="Admin Clearance"
                name="adminClearance"
                value={adminClearance}
                onChange={(e) => setAdminClearance(e.target.value as Clearance)}
                hint="Your employee clearance badge on the org graph."
                error={formError?.fieldErrors.adminClearance}
              >
                <option value="Confidential">Confidential</option>
                <option value="Internal">Internal</option>
              </SelectField>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
              {hasExistingCompany && onCancel && (
                <Button variant="secondary" onClick={onCancel}>
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                loading={submitting}
                loadingLabel="Creating company..."
                className="ps-4 pe-3.5"
              >
                <span>Create Company Workspace</span>
                <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
