import { Check } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  CreateEmployeeSchema,
  UpdateEmployeeSchema,
  type Clearance
} from '@innovedam/shared';
import { api, type EmployeeDto } from '../../lib/api';
import { extractApiError, validateForm, type ParsedValidationError } from '../../lib/validation';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { FormErrorBanner, SelectField, TextField } from '../ui/FormField';
import { Modal } from '../ui/Modal';

export function EmployeeFormModal({
  open,
  companyId,
  employees,
  editingEmployee,
  defaultManagerId,
  onClose,
  onSaved
}: {
  open: boolean;
  companyId: string;
  employees: EmployeeDto[];
  editingEmployee: EmployeeDto | null;
  defaultManagerId?: string | null;
  onClose: () => void;
  onSaved: (employee: EmployeeDto, mode: 'create' | 'edit') => Promise<void>;
}) {
  const isEdit = editingEmployee !== null;
  const teamDatalistId = useId();

  const [employeeCode, setEmployeeCode] = useState('');
  const [team, setTeam] = useState('');
  const [role, setRole] = useState('');
  const [managerId, setManagerId] = useState<string>('');
  const [clearance, setClearance] = useState<Clearance>('Internal');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<ParsedValidationError | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editingEmployee) {
      setEmployeeCode(editingEmployee.employeeCode);
      setTeam(editingEmployee.team);
      setRole(editingEmployee.role);
      setManagerId(editingEmployee.managerId ?? '');
      setClearance(editingEmployee.clearance);
    } else {
      setEmployeeCode('');
      setTeam('');
      setRole('');
      setManagerId(defaultManagerId ?? '');
      setClearance('Internal');
    }
  }, [open, editingEmployee, defaultManagerId]);

  const existingTeams = Array.from(new Set(employees.map((e) => e.team))).sort();
  const managerChoices = employees.filter((e) => e.id !== editingEmployee?.id);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (isEdit && editingEmployee) {
      const payload = {
        team: team.trim(),
        role: role.trim(),
        managerId: managerId === '' ? null : managerId,
        clearance
      };
      const validated = validateForm(UpdateEmployeeSchema, payload);
      if (!validated.ok) {
        setFormError(validated.error);
        return;
      }

      setSubmitting(true);
      try {
        const updated = await api.updateEmployee(companyId, editingEmployee.id, validated.data);
        await onSaved(updated, 'edit');
        onClose();
      } catch (err) {
        setFormError(extractApiError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const payload = {
      ...(employeeCode.trim() ? { employeeCode: employeeCode.trim() } : {}),
      team: team.trim(),
      role: role.trim(),
      managerId: managerId === '' ? null : managerId,
      clearance
    };
    const validated = validateForm(CreateEmployeeSchema, payload);
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createEmployee(companyId, validated.data);
      await onSaved(created, 'create');
      onClose();
    } catch (err) {
      setFormError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit Employee · ${editingEmployee?.employeeCode}` : 'Add Employee'}
      subtitle={
        isEdit
          ? 'Update department team, role title, reporting manager, or clearance level.'
          : 'Add a person or org seat to the company hierarchy. Top-level leads can have no reporting manager.'
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && (
          <FormErrorBanner
            title={isEdit ? 'Could not update employee' : 'Could not add employee'}
            message={formError.message}
            details={formError.details}
          />
        )}

        {isEdit && editingEmployee ? (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <span className="text-xs font-medium text-slate-600">Employee Code</span>
            <Badge variant="neutral" className="font-mono tabular-nums">
              {editingEmployee.employeeCode}
            </Badge>
          </div>
        ) : (
          <TextField
            label="Employee Code (Optional)"
            name="employeeCode"
            placeholder="Leave blank for auto code (e.g. EMP-002)"
            hint="Optional unique identifier within this company (max 40 chars)."
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value)}
            error={formError?.fieldErrors.employeeCode}
          />
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Team / Department"
            name="team"
            required
            requiredMark
            list={teamDatalistId}
            placeholder="e.g. Engineering, Finance, HR"
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            error={formError?.fieldErrors.team}
          />
          <datalist id={teamDatalistId}>
            {existingTeams.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>

          <TextField
            label="Role / Title"
            name="role"
            required
            requiredMark
            placeholder="e.g. VP Engineering, Manager, Analyst"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            error={formError?.fieldErrors.role}
          />
        </div>

        <SelectField
          label="Reporting Manager"
          name="managerId"
          value={managerId}
          onChange={(e) => setManagerId(e.target.value)}
          hint="Choose 'No manager (Top-level)' for executive or root nodes, or select a manager from this company."
          error={formError?.fieldErrors.managerId}
        >
          <option value="">No manager (Top-level)</option>
          {managerChoices.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.employeeCode} — {emp.role} ({emp.team})
            </option>
          ))}
        </SelectField>

        <SelectField
          label="Clearance Level"
          name="clearance"
          value={clearance}
          onChange={(e) => setClearance(e.target.value as Clearance)}
          hint="Controls access to Confidential decisions and deliverables."
          error={formError?.fieldErrors.clearance}
        >
          <option value="Internal">Internal</option>
          <option value="Confidential">Confidential</option>
        </SelectField>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={submitting}
            loadingLabel={isEdit ? 'Saving changes...' : 'Adding employee...'}
            className="ps-3.5 pe-4"
          >
            <Check className="size-4" strokeWidth={2} aria-hidden="true" />
            <span>{isEdit ? 'Save Employee' : 'Add Employee'}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
