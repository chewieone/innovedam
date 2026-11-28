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
  viewerClearance: Clearance,
  isCompanyAdmin = false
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
    [decision.rootWorkCode],
    isCompanyAdmin
  );

  return {
    ...redacted,
    originalAuthorCode: decision.deciderCode,
    originalAuthorTeam: decision.deciderTeam
  };
}

/**
 * Authorizes execution-progress edits on `workItemTeam`.
 * Allowed only for:
 *  - Company Admin in the same company
 *  - Same-team Manager (`Employee.role === 'Manager'` and `Employee.team === workItemTeam`)
 *  - Active holder of a `TEAM_LEAD` RoleSeat in the same company explicitly assigned to `workItemTeam`
 * Generic tracking seats (`HR`, `ROLE_MEMBER`) grant zero progress-edit permission.
 */
export function assertCanUpdateTeamProgress(
  membership: MembershipContext,
  workItemTeam: string,
  userRoleSeats: RoleSeatEntity[] = []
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

  const normalizedTargetTeam = workItemTeam.toLowerCase();
  const isSameTeamManager =
    membership.employee.role.toLowerCase() === 'manager' &&
    membership.employee.team.toLowerCase() === normalizedTargetTeam;

  if (isSameTeamManager) {
    return membership.employee;
  }

  const hasAssignedTeamLeadSeat = userRoleSeats.some(
    (seat) =>
      seat.companyId === membership.company.id &&
      seat.seatType === 'TEAM_LEAD' &&
      seat.activeUserId !== null &&
      seat.activeUserId === membership.employee!.userId &&
      (seat.activeEmployeeId === null || seat.activeEmployeeId === membership.employee!.id) &&
      seat.assignedTeams.some((team) => team.toLowerCase() === normalizedTargetTeam)
  );

  if (hasAssignedTeamLeadSeat) {
    return membership.employee;
  }

  throw new AppError(
    403,
    'TEAM_LEAD_REQUIRED',
    `Only a Manager or delegated TEAM_LEAD seat for team "${workItemTeam}" or a Company Admin may update execution progress`
  );
}

export async function getAssignedTeamsTracking(params: {
  companyId: string;
  userId: string;
  membership: MembershipContext;
  requestedTeam?: string;
  legacyHrErrorCodes?: boolean;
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
      visibility: Clearance;
      isRedacted: boolean;
      executionProgress: WorkExecutionProgressEntity | null;
    }>;
  }>;
}> {
  const roleSeats = await params.extensionRepo.findRoleSeatsForUser(
    params.companyId,
    params.userId
  );

  if (roleSeats.length === 0 && !params.membership.isAdmin) {
    throw new AppError(
      403,
      params.legacyHrErrorCodes ? 'HR_ROLE_SEAT_REQUIRED' : 'ROLE_SEAT_REQUIRED',
      'No active role seat is assigned to your account in this company'
    );
  }

  // Scope strictly to teams explicitly assigned to the active holder's role seat(s),
  // regardless of department/seatType, and never via downward org-hierarchy traversal.
  const assignedTeamSet = new Set<string>();
  for (const seat of roleSeats) {
    for (const team of seat.assignedTeams) {
      assignedTeamSet.add(team);
    }
  }

  if (params.requestedTeam && !assignedTeamSet.has(params.requestedTeam)) {
    throw new AppError(
      403,
      params.legacyHrErrorCodes ? 'UNASSIGNED_HR_TEAM' : 'UNASSIGNED_TEAM',
      `Team "${params.requestedTeam}" is not explicitly assigned to your role seat`
    );
  }

  const assignedTeams = [...assignedTeamSet].sort();
  if (assignedTeams.length === 0) {
    return { assignedTeams: [], roleSeats, trackedDecisions: [] };
  }

  // Always evaluate R4 redaction and Confidential work-item masking using the ACTIVE viewer's own clearance.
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
      visibility: Clearance;
      isRedacted: boolean;
      executionProgress: WorkExecutionProgressEntity | null;
    }>;
  }> = [];

  if (!dataset) {
    return { assignedTeams, roleSeats, trackedDecisions };
  }

  for (const dec of decisions) {
    // Run FULL PS-02 ripple traversal first without cutting off dependency chains,
    // then project onto the seat's explicitly assigned teams + enforce active viewer's clearance.
    const ripple = computeDecisionRipple(dataset, dec.decisionCode, viewerClearance, {
      isAdmin: params.membership.isAdmin
    });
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
        visibility: node.visibility,
        isRedacted: node.isRedacted ?? false,
        executionProgress: progressByWorkCode.get(node.workId) ?? null
      }))
    });
  }

  return {
    assignedTeams,
    roleSeats,
    trackedDecisions
  };
}

export const getHrAssignedTeamsTracking = getAssignedTeamsTracking;
