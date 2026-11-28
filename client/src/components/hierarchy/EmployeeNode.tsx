import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Lock, Users } from 'lucide-react';
import { Badge } from '../ui/Badge';
import type { EmployeeNodeData } from './hierarchyLayout';

export function EmployeeNode({ data }: NodeProps<Node<EmployeeNodeData>>) {
  const { employee, directReportsCount, isSelected, isCurrentUser } = data;
  const isTopLevel = !employee.managerId;

  return (
    <div
      className={`w-[248px] rounded-xl bg-white p-3.5 text-left transition-[box-shadow,border-color] duration-150 ease-[var(--ease-out)] ${
        isSelected
          ? 'border-2 border-blue-700 shadow-md'
          : 'surface-elevated surface-interactive'
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-slate-500 !bg-white"
        isConnectable={false}
      />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
          {employee.employeeCode}
          {isCurrentUser ? ' · You' : ''}
        </span>
        <Badge variant={employee.clearance === 'Confidential' ? 'confidential' : 'neutral'}>
          {employee.clearance === 'Confidential' && (
            <Lock className="size-3" strokeWidth={2} aria-hidden="true" />
          )}
          <span>{employee.clearance}</span>
        </Badge>
      </div>

      <p className="truncate text-sm font-semibold text-slate-950" title={employee.role}>
        {employee.role}
      </p>
      <p className="mt-0.5 truncate text-xs text-slate-600" title={employee.team}>
        {employee.team}
      </p>

      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-600">
        <span className="font-medium text-slate-700">
          {isTopLevel ? 'Top-level' : 'Reports up'}
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Users className="size-3" strokeWidth={1.75} aria-hidden="true" />
          {directReportsCount} {directReportsCount === 1 ? 'report' : 'reports'}
        </span>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-slate-500 !bg-white"
        isConnectable={false}
      />
    </div>
  );
}
