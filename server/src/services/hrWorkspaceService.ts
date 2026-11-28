import type { Clearance, RedactedDecisionDto } from '@innovedam/shared';
import { AppError } from '../middleware/errorHandler.js';
import type {
  DecisionEntity,
  EmployeeEntity,
  MembershipContext,
  RoleSeatEntity,
  WorkbookRepository,
  WorkExecutionProgressEntity,
  WorkspaceExtensionRepository
} from '../repositories/ports.js';
import { redactDecisionForViewer } from './redactionService.js';
import { computeDecisionRipple } from './rippleEngine.js';

export function projectDecisionForViewer(
  decision: DecisionEntity,
  viewerClearance: Clearance
): RedactedDecisionDto & { originalAuthorCode: string; originalAuthorTeam: string } {
  const redacted = redactDecisionForViewer(
    {
      decisionId: decision.decisionCode,
      timestamp: decision.occurredAt,
      programId: decision.programCode,
      rootWorkId: decision.rootWorkCode,
      deciderId: decision.deciderCode,
      deciderTeam: decision.deciderTeam,
      decisionType: decision.decisionType,
      status: decision.status,
      visibility: decision.visibility,
      reversesId: decision.reversesDecisionCode,
      decisionText: decision.decisionText
    },
    viewerClearance,
    decision.status === 'Draft'
      ? 'None'
      : decision.decisionType === 'Reverse' || decision.reversesDecisionCode
        ? 'Withdrawn_Review'
        : 'Active',
    [decision.rootWorkCode]
  );

  return {
    ...redacted,
    originalAuthorCode: decision.deciderCode,
    originalAuthorTeam: decision.deciderTeam
  };
}

export function assertCanUpdateTeamProgress(
  membership: MembershipContext,
  workItemTeam: string
): EmployeeEntity {
  if (!membership.employee) {
    throw new AppError(
      403,
      'EMPLOYEE_RECORD_REQUIRED',
      'An approved employee record is required to update execution progress'
    );
  }

  if (membership.isAdmin) {
    return membership.employee;
  }

  const isTeamManager =
    membership.employee.role.toLowerCase() === 'manager' &&
    membership.employee.team.toLowerCase() === workItemTeam.toLowerCase();

  if (!isTeamManager) {
    throw new AppError(
      403,
      'TEAM_LEAD_REQUIRED',
      `Only the Team Lead (Manager) of team "${workItemTeam}" or a Company Admin may update execution progress`
    );
  }

  return membership.employee;
}

export async function getHrAssignedTeamsTracking(params: {
  companyId: string;
  userId: string;
  membership: MembershipContext;
  requestedTeam?: string;
  workbookRepo: WorkbookRepository;
  extensionRepo: WorkspaceExtensionRepository;
}): Promise<{
  assignedTeams: string[];
  roleSeats: RoleSeatEntity[];
  trackedDecisions: Array<{
    decision: ReturnType<typeof projectDecisionForViewer>;
    affectedAssignedWorkItems: Array<{
      workCode: string;
      programCode: string;
      deliverable: string;
      ownerCode: string;
      team: string;
      status: 'Open' | 'Closed';
      executionProgress: WorkExecutionProgressEntity | null;
    }>;
  }>;
}> {
  const allSeats = await params.extensionRepo.findRoleSeatsForUser(
    params.companyId,
    params.userId
  );
  const hrSeats = allSeats.filter((s) => s.seatType === 'HR');

  if (hrSeats.length === 0 && !params.membership.isAdmin) {
    throw new AppError(
      403,
      'HR_ROLE_SEAT_REQUIRED',
      'No active HR role seat is assigned to your account in this company'
    );
  }

  // HR sees ONLY teams explicitly assigned to their HR role seat(s), NEVER downward org hierarchy.
  const assignedTeamSet = new Set<string>();
  for (const seat of hrSeats) {
    for (const team of seat.assignedTeams) {
      assignedTeamSet.add(team);
    }
  }

  if (params.requestedTeam && !assignedTeamSet.has(params.requestedTeam)) {
    throw new AppError(
      403,
      'UNASSIGNED_HR_TEAM',
      `Team "${params.requestedTeam}" is not explicitly assigned to your HR role seat`
    );
  }

  const assignedTeams = [...assignedTeamSet].sort();
  if (assignedTeams.length === 0) {
    return { assignedTeams: [], roleSeats: hrSeats, trackedDecisions: [] };
  }

  const viewerClearance: Clearance = params.membership.employee?.clearance ?? 'Internal';
  const [decisions, dataset, progressRows] = await Promise.all([
    params.workbookRepo.listDecisions(params.companyId),
    params.workbookRepo.getRippleDataset(params.companyId),
    params.extensionRepo.listWorkExecutionProgress(params.companyId)
  ]);

  const progressByWorkCode = new Map(progressRows.map((p) => [p.workCode, p]));
  const filterTeams = params.requestedTeam ? new Set([params.requestedTeam]) : assignedTeamSet;

  const trackedDecisions: Array<{
    decision: ReturnType<typeof projectDecisionForViewer>;
    affectedAssignedWorkItems: Array<{
      workCode: string;
      programCode: string;
      deliverable: string;
      ownerCode: string;
      team: string;
      status: 'Open' | 'Closed';
      executionProgress: WorkExecutionProgressEntity | null;
    }>;
  }> = [];

  if (!dataset) {
    return { assignedTeams, roleSeats: hrSeats, trackedDecisions };
  }

  for (const dec of decisions) {
    // Run FULL PS-02 ripple traversal first without cutting off dependency chains,
    // then project onto HR's explicitly assigned teams + enforce active viewer's R4 clearance!
    const ripple = computeDecisionRipple(dataset, dec.decisionCode, viewerClearance);
    const assignedAffected = ripple.affectedNodes.filter((node) =>
      filterTeams.has(node.team)
    );

    if (assignedAffected.length === 0) continue;

    trackedDecisions.push({
      decision: {
        ...ripple.decision,
        originalAuthorCode: dec.deciderCode,
        originalAuthorTeam: dec.deciderTeam
      },
      affectedAssignedWorkItems: assignedAffected.map((node) => ({
        workCode: node.workId,
        programCode: node.programId,
        deliverable: node.deliverable,
        ownerCode: node.ownerId,
        team: node.team,
        status: node.status,
        executionProgress: progressByWorkCode.get(node.workId) ?? null
      }))
    });
  }

  return {
    assignedTeams,
    roleSeats: hrSeats,
    trackedDecisions
  };
}
