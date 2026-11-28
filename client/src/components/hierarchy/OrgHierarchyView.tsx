import {
  Background,
  Controls,
  ReactFlow,
  type NodeMouseHandler,
  type ReactFlowInstance
} from '@xyflow/react';
import {
  CheckCircle2,
  GitFork,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type EmployeeDto, type MembershipSummaryDto } from '../../lib/api';
import { extractApiError } from '../../lib/validation';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { FormErrorBanner } from '../ui/FormField';
import { EmployeeFormModal } from './EmployeeFormModal';
import { EmployeeNode } from './EmployeeNode';
import { buildEmployeeHierarchyLayout } from './hierarchyLayout';

const NODE_TYPES = {
  employeeNode: EmployeeNode
};

export function OrgHierarchyView({
  membership
}: {
  membership: MembershipSummaryDto;
}) {
  const companyId = membership.company.id;
  const isAdmin = membership.isAdmin;
  const currentEmployeeId = membership.employee?.id ?? null;

  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeDto | null>(null);
  const [defaultManagerId, setDefaultManagerId] = useState<string | null>(null);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance | null>(null);

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const items = await api.listEmployees(companyId);
      setEmployees(items);
      setSelectedId((prev) =>
        prev && items.some((e) => e.id === prev) ? prev : (items[0]?.id ?? null)
      );
    } catch (err) {
      setLoadError(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void fetchEmployees();
  }, [fetchEmployees]);

  const layout = useMemo(
    () => buildEmployeeHierarchyLayout(employees, selectedId, currentEmployeeId),
    [employees, selectedId, currentEmployeeId]
  );

  const structureKey = useMemo(
    () => employees.map((e) => `${e.id}:${e.managerId ?? ''}`).join('|'),
    [employees]
  );

  useEffect(() => {
    if (!flowInstance || employees.length === 0) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = requestAnimationFrame(() => {
      void flowInstance.fitView({
        padding: 0.25,
        maxZoom: 1,
        duration: reduceMotion ? 0 : 200
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [flowInstance, structureKey, employees.length]);

  const teams = useMemo(
    () => Array.from(new Set(employees.map((e) => e.team))).sort(),
    [employees]
  );

  const topLevelCount = useMemo(
    () => employees.filter((e) => !e.managerId).length,
    [employees]
  );

  const confidentialCount = useMemo(
    () => employees.filter((e) => e.clearance === 'Confidential').length,
    [employees]
  );

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedId) ?? null,
    [employees, selectedId]
  );

  const selectedManager = useMemo(
    () =>
      selectedEmployee?.managerId
        ? (employees.find((e) => e.id === selectedEmployee.managerId) ?? null)
        : null,
    [employees, selectedEmployee]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return layout.rows.filter(({ employee }) => {
      if (teamFilter !== 'ALL' && employee.team !== teamFilter) return false;
      if (!q) return true;
      return (
        employee.employeeCode.toLowerCase().includes(q) ||
        employee.role.toLowerCase().includes(q) ||
        employee.team.toLowerCase().includes(q)
      );
    });
  }, [layout.rows, teamFilter, searchQuery]);

  const openAddModal = (preselectedManagerId: string | null = null) => {
    setEditingEmployee(null);
    setDefaultManagerId(preselectedManagerId);
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeDto) => {
    setEditingEmployee(emp);
    setDefaultManagerId(null);
    setModalOpen(true);
  };

  const handleNodeClick: NodeMouseHandler = (_event, node) => {
    setSelectedId(node.id);
  };

  const handleSaved = async (saved: EmployeeDto, mode: 'create' | 'edit') => {
    await fetchEmployees();
    setSelectedId(saved.id);
    setStatusNotice(
      mode === 'create'
        ? `Added ${saved.employeeCode} (${saved.role} · ${saved.team}) to ${membership.company.name}.`
        : `Updated ${saved.employeeCode} (${saved.role} · ${saved.team}).`
    );
  };

  return (
    <div className="space-y-6">
      <div className="stage-enter flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
              {membership.company.name} · Organization Hierarchy
            </h2>
            <Badge variant="primary">Org Setup</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Manage employees across departments, assign reporting managers, and inspect the full
            company reporting tree.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void fetchEmployees()}
            loading={loading}
            loadingLabel="Refreshing..."
            className="ps-3.5 pe-4"
          >
            <RefreshCw className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          {isAdmin && (
            <Button
              onClick={() => openAddModal(selectedEmployee?.id ?? null)}
              className="ps-3.5 pe-4"
            >
              <UserPlus className="size-4" strokeWidth={2} aria-hidden="true" />
              <span>Add Employee</span>
            </Button>
          )}
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-700" strokeWidth={2} aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium text-emerald-900 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-blue-700"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <FormErrorBanner title="Failed to load company hierarchy" message={loadError} />
      )}

      <div className="stage-enter stage-enter-delay-1 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="surface-elevated rounded-2xl bg-white p-4">
          <p className="text-xs font-medium text-slate-600">Employees</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">
            {employees.length}
          </p>
        </div>
        <div className="surface-elevated rounded-2xl bg-white p-4">
          <p className="text-xs font-medium text-slate-600">Teams</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">
            {teams.length}
          </p>
        </div>
        <div className="surface-elevated rounded-2xl bg-white p-4">
          <p className="text-xs font-medium text-slate-600">Top-Level Nodes</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">
            {topLevelCount}
          </p>
        </div>
        <div className="surface-elevated rounded-2xl bg-white p-4">
          <p className="text-xs font-medium text-slate-600">Confidential Clearance</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">
            {confidentialCount}
          </p>
        </div>
      </div>

      {loading && employees.length === 0 ? (
        <Card title="Loading hierarchy...">
          <div className="space-y-3 py-6">
            <div className="h-24 rounded-xl bg-slate-100 motion-safe:animate-pulse" />
            <div className="h-14 rounded-xl bg-slate-100 motion-safe:animate-pulse" />
          </div>
        </Card>
      ) : employees.length === 0 ? (
        <Card title="Company Hierarchy">
          <EmptyState
            icon={<Users className="size-5" strokeWidth={1.75} aria-hidden="true" />}
            title="No employees in this company yet"
            description="Add the first employee or top-level lead to initialize the reporting structure."
            action={
              isAdmin ? (
                <Button onClick={() => openAddModal(null)} className="ps-3.5 pe-4">
                  <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                  <span>Add First Employee</span>
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <div className="stage-enter stage-enter-delay-2 grid gap-6 lg:grid-cols-12">
            <Card
              className="lg:col-span-8"
              title="Visual Reporting Graph"
              subtitle="Click any node to inspect reporting links or edit role and manager assignments."
            >
              <div className="h-[420px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <ReactFlow
                  nodes={layout.nodes}
                  edges={layout.edges}
                  nodeTypes={NODE_TYPES}
                  onInit={(instance) => setFlowInstance(instance as unknown as ReactFlowInstance)}
                  onNodeClick={handleNodeClick}
                  fitView
                  fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
                  minZoom={0.35}
                  maxZoom={1.6}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background gap={20} size={1} color="#cbd5e1" />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
            </Card>

            <Card
              className="lg:col-span-4"
              title="Selected Node"
              subtitle="Details for the currently selected employee."
            >
              {selectedEmployee ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {selectedEmployee.employeeCode}
                      </span>
                      <Badge
                        variant={
                          selectedEmployee.clearance === 'Confidential'
                            ? 'confidential'
                            : 'neutral'
                        }
                      >
                        {selectedEmployee.clearance === 'Confidential' && (
                          <Lock className="size-3" strokeWidth={2} aria-hidden="true" />
                        )}
                        <span>{selectedEmployee.clearance}</span>
                      </Badge>
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-slate-950">
                      {selectedEmployee.role}
                    </h3>
                    <p className="text-sm text-slate-600">{selectedEmployee.team}</p>
                  </div>

                  <dl className="space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-600">Reports To</dt>
                      <dd className="text-right font-medium text-slate-900">
                        {selectedManager
                          ? `${selectedManager.employeeCode} (${selectedManager.role})`
                          : 'No manager (Top-level)'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-600">Direct Reports</dt>
                      <dd className="font-medium tabular-nums text-slate-900">
                        {
                          employees.filter((e) => e.managerId === selectedEmployee.id)
                            .length
                        }
                      </dd>
                    </div>
                  </dl>

                  {isAdmin && (
                    <div className="flex flex-col gap-2 pt-1">
                      <Button
                        variant="secondary"
                        onClick={() => openEditModal(selectedEmployee)}
                        className="w-full ps-3.5 pe-4"
                      >
                        <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>Edit Employee</span>
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => openAddModal(selectedEmployee.id)}
                        className="w-full ps-3.5 pe-4"
                      >
                        <GitFork className="size-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>Add Direct Report</span>
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  Select any employee from the graph or directory below to view details.
                </p>
              )}
            </Card>
          </div>

          <Card
            title="Hierarchy Directory"
            subtitle="Keyboard-accessible indented reporting table across the entire company."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Filter employees by code, role, or team"
                    placeholder="Filter code, role, team..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="min-h-10 rounded-lg border border-slate-500 bg-white ps-9 pe-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-700"
                  />
                </div>
                <select
                  aria-label="Filter by department team"
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className="min-h-10 rounded-lg border border-slate-500 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-700"
                >
                  <option value="ALL">All Teams ({employees.length})</option>
                  {teams.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            }
          >
            {filteredRows.length === 0 ? (
              <EmptyState
                icon={<Search className="size-5" strokeWidth={1.75} aria-hidden="true" />}
                title="No matching employees"
                description="Try clearing the search query or switching back to All Teams."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('');
                      setTeamFilter('ALL');
                    }}
                  >
                    Reset Filters
                  </Button>
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Employee
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Team
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Role
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Reporting Manager
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Clearance
                      </th>
                      {isAdmin && (
                        <th scope="col" className="px-4 py-3 text-right">
                          Actions
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {filteredRows.map(({ employee, depth, manager }) => {
                      const isRowSelected = employee.id === selectedId;
                      return (
                        <tr
                          key={employee.id}
                          onClick={() => setSelectedId(employee.id)}
                          className={`cursor-pointer transition-colors duration-100 ease-[var(--ease-out)] ${
                            isRowSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div
                              className="flex items-center gap-2"
                              style={{ paddingLeft: `${Math.min(depth, 5) * 18}px` }}
                            >
                              {depth > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="text-xs text-slate-400"
                                >
                                  └
                                </span>
                              )}
                              <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                                {employee.employeeCode}
                              </span>
                              {employee.id === currentEmployeeId && (
                                <Badge variant="primary">You</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{employee.team}</td>
                          <td className="px-4 py-3 font-medium text-slate-950">
                            {employee.role}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {manager ? (
                              <span>
                                <span className="font-mono text-xs font-medium tabular-nums text-slate-800">
                                  {manager.employeeCode}
                                </span>{' '}
                                · {manager.role}
                              </span>
                            ) : (
                              <span className="text-slate-500">Top-level (None)</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                employee.clearance === 'Confidential'
                                  ? 'confidential'
                                  : 'neutral'
                              }
                            >
                              {employee.clearance === 'Confidential' && (
                                <Lock
                                  className="size-3"
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                              )}
                              <span>{employee.clearance}</span>
                            </Badge>
                          </td>
                          {isAdmin && (
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Button
                                variant="secondary"
                                size="sm"
                                aria-label={`Edit ${employee.employeeCode}`}
                                onClick={() => openEditModal(employee)}
                                className="ps-2.5 pe-3"
                              >
                                <Pencil
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span>Edit</span>
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {isAdmin && (
        <EmployeeFormModal
          open={modalOpen}
          companyId={companyId}
          employees={employees}
          editingEmployee={editingEmployee}
          defaultManagerId={defaultManagerId}
          onClose={() => setModalOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
