import type { Edge, Node } from '@xyflow/react';
import type { EmployeeDto } from '../../lib/api';

export interface EmployeeNodeData extends Record<string, unknown> {
  employee: EmployeeDto;
  directReportsCount: number;
  managerLabel: string;
  isSelected: boolean;
  isCurrentUser: boolean;
}

export interface FlattenedHierarchyRow {
  employee: EmployeeDto;
  depth: number;
  directReportsCount: number;
  manager: EmployeeDto | null;
}

export interface HierarchyLayoutResult {
  nodes: Node<EmployeeNodeData>[];
  edges: Edge[];
  rows: FlattenedHierarchyRow[];
}

const NODE_WIDTH = 248;
const HORIZONTAL_GAP = 36;
const VERTICAL_STEP = 168;

export function buildEmployeeHierarchyLayout(
  employees: EmployeeDto[],
  selectedEmployeeId: string | null,
  currentEmployeeId: string | null
): HierarchyLayoutResult {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const childrenByManager = new Map<string, EmployeeDto[]>();
  const roots: EmployeeDto[] = [];

  const sorted = [...employees].sort((a, b) => {
    if (a.employeeCode === 'ADMIN-01') return -1;
    if (b.employeeCode === 'ADMIN-01') return 1;
    return a.employeeCode.localeCompare(b.employeeCode);
  });

  for (const emp of sorted) {
    if (emp.managerId && byId.has(emp.managerId) && emp.managerId !== emp.id) {
      const list = childrenByManager.get(emp.managerId) ?? [];
      list.push(emp);
      childrenByManager.set(emp.managerId, list);
    } else {
      roots.push(emp);
    }
  }

  // Compute leaf-span widths so sibling subtrees never collide horizontally.
  const spanCache = new Map<string, number>();
  const measureSpan = (empId: string, stack: Set<string>): number => {
    const cached = spanCache.get(empId);
    if (cached !== undefined) return cached;
    if (stack.has(empId)) return 1;

    stack.add(empId);
    const kids = childrenByManager.get(empId) ?? [];
    const span =
      kids.length === 0
        ? 1
        : kids.reduce((sum, kid) => sum + measureSpan(kid.id, stack), 0);
    stack.delete(empId);
    spanCache.set(empId, span);
    return span;
  };

  for (const root of roots) {
    measureSpan(root.id, new Set());
  }

  const nodes: Node<EmployeeNodeData>[] = [];
  const edges: Edge[] = [];
  const rows: FlattenedHierarchyRow[] = [];
  const placed = new Set<string>();

  const slotUnit = NODE_WIDTH + HORIZONTAL_GAP;

  const placeSubtree = (emp: EmployeeDto, depth: number, leftSlot: number) => {
    if (placed.has(emp.id)) return;
    placed.add(emp.id);

    const span = spanCache.get(emp.id) ?? 1;
    const centerX = (leftSlot + span / 2) * slotUnit - NODE_WIDTH / 2;
    const posY = depth * VERTICAL_STEP;

    const kids = childrenByManager.get(emp.id) ?? [];
    const manager = emp.managerId ? (byId.get(emp.managerId) ?? null) : null;

    nodes.push({
      id: emp.id,
      type: 'employeeNode',
      position: { x: centerX, y: posY },
      data: {
        employee: emp,
        directReportsCount: kids.length,
        managerLabel: manager ? `${manager.employeeCode} · ${manager.role}` : 'Top-level',
        isSelected: emp.id === selectedEmployeeId,
        isCurrentUser: emp.id === currentEmployeeId
      }
    });

    rows.push({
      employee: emp,
      depth,
      directReportsCount: kids.length,
      manager
    });

    let cursorSlot = leftSlot;
    for (const kid of kids) {
      if (!placed.has(kid.id)) {
        edges.push({
          id: `edge-${emp.id}-${kid.id}`,
          source: emp.id,
          target: kid.id,
          type: 'smoothstep',
          style: { stroke: '#64748b', strokeWidth: 1.75 }
        });
        const kidSpan = spanCache.get(kid.id) ?? 1;
        placeSubtree(kid, depth + 1, cursorSlot);
        cursorSlot += kidSpan;
      }
    }
  };

  let nextRootSlot = 0;
  for (const root of roots) {
    const span = spanCache.get(root.id) ?? 1;
    placeSubtree(root, 0, nextRootSlot);
    nextRootSlot += span;
  }

  // Fallback for any disconnected cycle nodes so every employee always remains visible
  for (const emp of sorted) {
    if (!placed.has(emp.id)) {
      placeSubtree(emp, 0, nextRootSlot);
      nextRootSlot += 1;
    }
  }

  return { nodes, edges, rows };
}
