import type {
  AuditLogDto,
  Clearance,
  DecisionStatus,
  ExecutionProgressState,
  NotificationActionState,
  OnboardingStatus,
  RoleSeatDto,
  RoleSeatType,
  WorkbookPayload,
  WorkExecutionProgressDto,
  WorkItemStatus
} from '@innovedam/shared';
import type { RippleDataset } from '../services/rippleEngine.js';

export interface UserEntity {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  isDemo: boolean;
}

export interface CompanyEntity {
  id: string;
  name: string;
  slug: string;
  adminUserId: string;
  createdAt: string;
}

export interface EmployeeEntity {
  id: string;
  companyId: string;
  employeeCode: string;
  userId: string | null;
  team: string;
  role: string;
  managerId: string | null;
  clearance: Clearance;
}

export interface OnboardingRequestEntity {
  id: string;
  companyId: string;
  userId: string;
  userEmail?: string;
  userFullName?: string;
  requestedTeam: string;
  requestedRole: string;
  targetManagerId: string | null;
  claimedEmployeeId: string | null;
  status: OnboardingStatus;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface WorkItemEntity {
  id: string;
  companyId: string;
  workCode: string;
  programCode: string;
  deliverable: string;
  ownerId: string;
  ownerCode: string;
  team: string;
  status: WorkItemStatus;
  dueDate: string;
  visibility: Clearance;
}

export interface DependencyEntity {
  id: string;
  companyId: string;
  dependentWorkCode: string;
  prerequisiteWorkCode: string;
  relationship: string;
}

export interface DecisionEntity {
  id: string;
  companyId: string;
  decisionCode: string;
  occurredAt: string;
  programCode: string;
  rootWorkCode: string;
  deciderEmployeeId: string;
  deciderCode: string;
  deciderTeam: string;
  decisionType: string;
  status: DecisionStatus;
  visibility: Clearance;
  reversesDecisionCode: string | null;
  decisionText: string;
}

export interface ImpactNotificationEntity {
  id: string;
  companyId: string;
  decisionId: string;
  decisionCode: string;
  decisionType: string;
  decisionVisibility: Clearance;
  deciderCode: string;
  deciderTeam: string;
  recipientEmployeeId: string;
  recipientEmployeeCode: string;
  actionState: NotificationActionState;
  safeContextSummary: string;
  rawDecisionText: string;
  affectedWorkCodes: string[];
  createdAt: string;
}

export type RoleSeatEntity = RoleSeatDto;
export type WorkExecutionProgressEntity = WorkExecutionProgressDto;
export type AuditLogEntity = AuditLogDto;

export interface MembershipContext {
  company: CompanyEntity;
  isAdmin: boolean;
  employee: EmployeeEntity | null;
  latestOnboardingRequest: OnboardingRequestEntity | null;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserEntity | null>;
  findUserById(id: string): Promise<UserEntity | null>;
  createUser(input: {
    email: string;
    fullName: string;
    passwordHash: string;
    isDemo?: boolean;
  }): Promise<UserEntity>;
  listMembershipsForUser(userId: string): Promise<MembershipContext[]>;
}

export interface CompanyRepository {
  listCompanies(): Promise<CompanyEntity[]>;
  listCompaniesForUser(userId: string): Promise<CompanyEntity[]>;
  findCompanyById(companyId: string): Promise<CompanyEntity | null>;
  getMembershipContext(companyId: string, userId: string): Promise<MembershipContext | null>;
  createCompanyWithAdmin(input: {
    name: string;
    slug: string;
    adminUserId: string;
    adminTeam: string;
    adminClearance: Clearance;
  }): Promise<{ company: CompanyEntity; adminEmployee: EmployeeEntity }>;
}

export interface OnboardingRepository {
  createRequest(input: {
    companyId: string;
    userId: string;
    requestedTeam: string;
    requestedRole: string;
    targetManagerCode?: string;
    claimedEmployeeCode?: string;
  }): Promise<OnboardingRequestEntity>;
  listRequests(companyId: string, status?: OnboardingStatus): Promise<OnboardingRequestEntity[]>;
  findRequestById(companyId: string, requestId: string): Promise<OnboardingRequestEntity | null>;
  reviewRequest(input: {
    companyId: string;
    requestId: string;
    reviewerUserId: string;
    decision: 'Approved' | 'Rejected';
    clearance?: Clearance;
    linkEmployeeCode?: string;
    assignedRole?: string;
    assignedTeam?: string;
  }): Promise<{ request: OnboardingRequestEntity; employee: EmployeeEntity | null }>;
}

export interface ImportSummary {
  employeesCount: number;
  workItemsCount: number;
  dependenciesCount: number;
  decisionsCount: number;
  rulesCount: number;
  notificationsMaterialized: number;
}

export interface WorkbookRepository {
  replaceCompanyDataset(companyId: string, payload: WorkbookPayload): Promise<ImportSummary>;
  getRippleDataset(companyId: string): Promise<RippleDataset | null>;
  listEmployees(companyId: string): Promise<EmployeeEntity[]>;
  createEmployee(input: {
    companyId: string;
    employeeCode?: string;
    team: string;
    role: string;
    managerId?: string | null;
    clearance?: Clearance;
  }): Promise<EmployeeEntity>;
  updateEmployee(input: {
    companyId: string;
    employeeKey: string;
    team?: string;
    role?: string;
    managerId?: string | null;
    clearance?: Clearance;
  }): Promise<EmployeeEntity>;
  listWorkItems(companyId: string): Promise<{
    workItems: WorkItemEntity[];
    dependencies: DependencyEntity[];
  }>;
  listDecisions(companyId: string): Promise<DecisionEntity[]>;
  findDecisionByCodeOrId(companyId: string, decisionKey: string): Promise<DecisionEntity | null>;
  createDraftDecision(input: {
    companyId: string;
    decisionCode?: string;
    programCode: string;
    rootWorkCode: string;
    deciderEmployeeId: string;
    decisionType: string;
    visibility: Clearance;
    decisionText: string;
  }): Promise<DecisionEntity>;
  approveDecision(companyId: string, decisionKey: string): Promise<DecisionEntity>;
  createAndApproveReversal(input: {
    companyId: string;
    targetDecisionKey: string;
    deciderEmployeeId: string;
    decisionCode?: string;
    decisionText: string;
    visibility?: Clearance;
  }): Promise<DecisionEntity>;
  listNotificationsForEmployee(
    companyId: string,
    employeeId: string
  ): Promise<ImpactNotificationEntity[]>;
}

export interface WorkspaceExtensionRepository {
  listRoleSeats(companyId: string): Promise<RoleSeatEntity[]>;
  createRoleSeat(input: {
    companyId: string;
    seatCode: string;
    seatType: RoleSeatType;
    roleLabel?: string | null;
    activeUserId: string | null;
    activeEmployeeId: string | null;
  }): Promise<RoleSeatEntity>;
  findRoleSeatsForUser(companyId: string, userId: string): Promise<RoleSeatEntity[]>;
  assignTeamsToSeat(
    companyId: string,
    seatId: string,
    teams: string[],
    assignedByUserId: string
  ): Promise<RoleSeatEntity>;
  handoffRoleSeat(
    companyId: string,
    seatId: string,
    successorUserId: string,
    successorEmployeeId: string | null
  ): Promise<RoleSeatEntity>;
  listWorkExecutionProgress(companyId: string): Promise<WorkExecutionProgressEntity[]>;
  upsertWorkExecutionProgress(input: {
    companyId: string;
    workCodeOrId: string;
    progressState: ExecutionProgressState;
    progressPercent: number;
    note: string | null;
    lastDecisionId: string | null;
    updatedByEmployeeId: string;
  }): Promise<WorkExecutionProgressEntity>;
}

export interface AuditLogRepository {
  recordAuditLog(input: {
    companyId: string;
    actorUserId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  }): Promise<AuditLogEntity>;
  listAuditLogs(companyId: string, limit?: number): Promise<AuditLogEntity[]>;
}
