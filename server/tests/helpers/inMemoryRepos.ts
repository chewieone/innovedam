import type {
  Clearance,
  DecisionStatus,
  OnboardingStatus,
  WorkbookPayload
} from '@innovedam/shared';
import { AppError } from '../../src/middleware/errorHandler.js';
import type {
  AuthRepository,
  CompanyEntity,
  CompanyRepository,
  DecisionEntity,
  DependencyEntity,
  EmployeeEntity,
  ImpactNotificationEntity,
  ImportSummary,
  MembershipContext,
  OnboardingRepository,
  OnboardingRequestEntity,
  RoleSeatEntity,
  UserEntity,
  WorkbookRepository,
  WorkExecutionProgressEntity,
  WorkItemEntity,
  WorkspaceExtensionRepository
} from '../../src/repositories/ports.js';
import type {
  ExecutionProgressState,
  RoleSeatType
} from '../../src/schemas/backendSchemas.js';
import { computeDecisionRipple, type RippleDataset } from '../../src/services/rippleEngine.js';

export class InMemoryTestBackend {
  private seq = 1;
  users = new Map<string, UserEntity>();
  companies = new Map<string, CompanyEntity>();
  employees = new Map<string, EmployeeEntity>();
  onboardingRequests = new Map<string, OnboardingRequestEntity>();
  workItems = new Map<string, WorkItemEntity>();
  dependencies: DependencyEntity[] = [];
  decisions = new Map<string, DecisionEntity>();
  notifications: ImpactNotificationEntity[] = [];
  roleSeats = new Map<string, RoleSeatEntity>();
  progressByWorkCode = new Map<string, WorkExecutionProgressEntity>();

  private nextId(prefix: string): string {
    return `${prefix}_${this.seq++}`;
  }

  authRepo: AuthRepository = {
    findUserByEmail: async (email) => {
      for (const u of this.users.values()) {
        if (u.email === email.toLowerCase()) return u;
      }
      return null;
    },
    findUserById: async (id) => this.users.get(id) ?? null,
    createUser: async (input) => {
      const id = this.nextId('usr');
      const user: UserEntity = {
        id,
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        isDemo: input.isDemo ?? false
      };
      this.users.set(id, user);
      return user;
    },
    listMembershipsForUser: async (userId) => {
      const results: MembershipContext[] = [];
      for (const company of this.companies.values()) {
        const ctx = await this.companyRepo.getMembershipContext(company.id, userId);
        if (ctx && (ctx.isAdmin || ctx.employee || ctx.latestOnboardingRequest)) {
          results.push(ctx);
        }
      }
      return results;
    }
  };

  companyRepo: CompanyRepository = {
    listCompanies: async () => [...this.companies.values()],
    listCompaniesForUser: async (userId) => {
      const list: CompanyEntity[] = [];
      for (const company of this.companies.values()) {
        const ctx = await this.companyRepo.getMembershipContext(company.id, userId);
        if (ctx && (ctx.isAdmin || ctx.employee || ctx.latestOnboardingRequest)) {
          list.push(company);
        }
      }
      return list;
    },
    findCompanyById: async (companyId) => this.companies.get(companyId) ?? null,
    getMembershipContext: async (companyId, userId) => {
      const company = this.companies.get(companyId);
      if (!company) return null;
      const employee =
        [...this.employees.values()].find(
          (e) => e.companyId === companyId && e.userId === userId
        ) ?? null;
      const requests = [...this.onboardingRequests.values()]
        .filter((r) => r.companyId === companyId && r.userId === userId)
        .reverse();
      return {
        company,
        isAdmin: company.adminUserId === userId,
        employee,
        latestOnboardingRequest: requests[0] ?? null
      };
    },
    createCompanyWithAdmin: async (input) => {
      const companyId = this.nextId('comp');
      const company: CompanyEntity = {
        id: companyId,
        name: input.name,
        slug: input.slug,
        adminUserId: input.adminUserId,
        createdAt: new Date().toISOString()
      };
      this.companies.set(companyId, company);

      const empId = this.nextId('emp');
      const adminEmployee: EmployeeEntity = {
        id: empId,
        companyId,
        employeeCode: 'ADMIN-01',
        userId: input.adminUserId,
        team: input.adminTeam,
        role: 'Manager',
        managerId: null,
        clearance: input.adminClearance
      };
      this.employees.set(empId, adminEmployee);
      return { company, adminEmployee };
    }
  };

  onboardingRepo: OnboardingRepository = {
    createRequest: async (input) => {
      const existingEmp = [...this.employees.values()].find(
        (e) => e.companyId === input.companyId && e.userId === input.userId
      );
      if (existingEmp) {
        throw new AppError(409, 'ALREADY_MEMBER', 'Already an approved member');
      }
      const user = this.users.get(input.userId);
      const id = this.nextId('req');
      const slot = input.claimedEmployeeCode
        ? [...this.employees.values()].find(
            (e) =>
              e.companyId === input.companyId && e.employeeCode === input.claimedEmployeeCode
          )
        : undefined;
      const mgr = input.targetManagerCode
        ? [...this.employees.values()].find(
            (e) =>
              e.companyId === input.companyId &&
              (e.id === input.targetManagerCode || e.employeeCode === input.targetManagerCode)
          )
        : undefined;

      const req: OnboardingRequestEntity = {
        id,
        companyId: input.companyId,
        userId: input.userId,
        userEmail: user?.email,
        userFullName: user?.fullName,
        requestedTeam: input.requestedTeam,
        requestedRole: input.requestedRole,
        targetManagerId: mgr?.id ?? slot?.managerId ?? null,
        claimedEmployeeId: slot?.id ?? null,
        status: 'Pending',
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: new Date().toISOString()
      };
      this.onboardingRequests.set(id, req);
      return req;
    },
    listRequests: async (companyId, status?: OnboardingStatus) =>
      [...this.onboardingRequests.values()].filter(
        (r) => r.companyId === companyId && (!status || r.status === status)
      ),
    findRequestById: async (companyId, requestId) => {
      const req = this.onboardingRequests.get(requestId);
      return req && req.companyId === companyId ? req : null;
    },
    reviewRequest: async (input) => {
      const req = this.onboardingRequests.get(input.requestId);
      if (!req || req.companyId !== input.companyId) {
        throw new AppError(404, 'ONBOARDING_REQUEST_NOT_FOUND', 'Request not found');
      }
      if (req.status !== 'Pending') {
        throw new AppError(409, 'REQUEST_ALREADY_REVIEWED', 'Already reviewed');
      }
      if (input.decision === 'Rejected') {
        req.status = 'Rejected';
        req.reviewedByUserId = input.reviewerUserId;
        req.reviewedAt = new Date().toISOString();
        return { request: req, employee: null };
      }

      let emp: EmployeeEntity | undefined;
      if (input.linkEmployeeCode) {
        emp = [...this.employees.values()].find(
          (e) => e.companyId === input.companyId && e.employeeCode === input.linkEmployeeCode
        );
        if (!emp) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
        emp.userId = req.userId;
        if (input.clearance) emp.clearance = input.clearance;
      } else if (req.claimedEmployeeId) {
        emp = this.employees.get(req.claimedEmployeeId);
        if (!emp) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Claimed employee missing');
        emp.userId = req.userId;
        if (input.clearance) emp.clearance = input.clearance;
      } else {
        const id = this.nextId('emp');
        emp = {
          id,
          companyId: input.companyId,
          employeeCode: `EMP-${String(this.employees.size + 1).padStart(3, '0')}`,
          userId: req.userId,
          team: input.assignedTeam ?? req.requestedTeam,
          role: input.assignedRole ?? req.requestedRole,
          managerId: req.targetManagerId,
          clearance: input.clearance ?? 'Internal'
        };
        this.employees.set(id, emp);
      }

      req.status = 'Approved';
      req.claimedEmployeeId = emp.id;
      req.reviewedByUserId = input.reviewerUserId;
      req.reviewedAt = new Date().toISOString();
      return { request: req, employee: emp };
    }
  };

  private materializeNotifications(companyId: string, dec: DecisionEntity): number {
    const dataset = this.buildRippleDatasetSync(companyId);
    if (!dataset) return 0;
    const ripple = computeDecisionRipple(dataset, dec.decisionCode, 'Confidential');
    if (!ripple.triggered) return 0;

    let count = 0;
    for (const ownerNotif of ripple.notifiedOwners) {
      const emp = [...this.employees.values()].find(
        (e) => e.companyId === companyId && e.employeeCode === ownerNotif.recipientEmployeeId
      );
      if (!emp) continue;

      this.notifications = this.notifications.filter(
        (n) => !(n.decisionId === dec.id && n.recipientEmployeeId === emp.id)
      );
      this.notifications.push({
        id: this.nextId('ntf'),
        companyId,
        decisionId: dec.id,
        decisionCode: dec.decisionCode,
        decisionType: dec.decisionType,
        decisionVisibility: dec.visibility,
        deciderCode: dec.deciderCode,
        deciderTeam: dec.deciderTeam,
        recipientEmployeeId: emp.id,
        recipientEmployeeCode: emp.employeeCode,
        actionState: ownerNotif.actionState,
        safeContextSummary: ownerNotif.safeActionContext,
        rawDecisionText: dec.decisionText,
        affectedWorkCodes: ownerNotif.affectedOpenWorkIds,
        createdAt: new Date().toISOString()
      });
      count += 1;
    }

    if (ripple.actionState === 'Withdrawn_Review' && ripple.reversedDecisionId) {
      for (const n of this.notifications) {
        if (n.companyId === companyId && n.decisionCode === ripple.reversedDecisionId) {
          n.actionState = 'Withdrawn_Review';
        }
      }
    }
    return count;
  }

  private buildRippleDatasetSync(companyId: string): RippleDataset | null {
    if (!this.companies.has(companyId)) return null;
    const emps = [...this.employees.values()].filter((e) => e.companyId === companyId);
    const codeById = new Map(emps.map((e) => [e.id, e.employeeCode]));
    return {
      employees: emps.map((e) => ({
        employeeId: e.employeeCode,
        team: e.team,
        role: e.role,
        managerId: e.managerId ? (codeById.get(e.managerId) ?? null) : null,
        clearance: e.clearance
      })),
      workItems: [...this.workItems.values()]
        .filter((w) => w.companyId === companyId)
        .map((w) => ({
          workId: w.workCode,
          programId: w.programCode,
          deliverable: w.deliverable,
          ownerId: w.ownerCode,
          team: w.team,
          status: w.status,
          dueDate: w.dueDate,
          visibility: w.visibility
        })),
      dependencies: this.dependencies
        .filter((d) => d.companyId === companyId)
        .map((d) => ({
          dependentWorkId: d.dependentWorkCode,
          prerequisiteWorkId: d.prerequisiteWorkCode,
          relationship: d.relationship
        })),
      decisions: [...this.decisions.values()]
        .filter((d) => d.companyId === companyId)
        .map((d) => ({
          decisionId: d.decisionCode,
          timestamp: d.occurredAt,
          programId: d.programCode,
          rootWorkId: d.rootWorkCode,
          deciderId: d.deciderCode,
          deciderTeam: d.deciderTeam,
          decisionType: d.decisionType,
          status: d.status as DecisionStatus,
          visibility: d.visibility,
          reversesId: d.reversesDecisionCode,
          decisionText: d.decisionText
        }))
    };
  }

  workbookRepo: WorkbookRepository = {
    replaceCompanyDataset: async (companyId, payload: WorkbookPayload): Promise<ImportSummary> => {
      for (const [k, v] of this.employees) if (v.companyId === companyId) this.employees.delete(k);
      for (const [k, v] of this.workItems) if (v.companyId === companyId) this.workItems.delete(k);
      this.dependencies = this.dependencies.filter((d) => d.companyId !== companyId);
      for (const [k, v] of this.decisions) if (v.companyId === companyId) this.decisions.delete(k);
      this.notifications = this.notifications.filter((n) => n.companyId !== companyId);

      const empIdByCode = new Map<string, string>();
      for (const row of payload.employees) {
        const id = this.nextId('emp');
        empIdByCode.set(row.employee_id, id);
        this.employees.set(id, {
          id,
          companyId,
          employeeCode: row.employee_id,
          userId: null,
          team: row.team,
          role: row.role,
          managerId: null,
          clearance: row.clearance
        });
      }
      for (const row of payload.employees) {
        if (row.manager_id) {
          const emp = this.employees.get(empIdByCode.get(row.employee_id)!)!;
          emp.managerId = empIdByCode.get(row.manager_id) ?? null;
        }
      }

      for (const row of payload.workItems) {
        const id = this.nextId('wrk');
        this.workItems.set(id, {
          id,
          companyId,
          workCode: row.work_id,
          programCode: row.program_id,
          deliverable: row.deliverable,
          ownerId: empIdByCode.get(row.owner_id)!,
          ownerCode: row.owner_id,
          team: row.team,
          status: row.status,
          dueDate: row.due_date,
          visibility: row.visibility
        });
      }

      for (const dep of payload.dependencies) {
        this.dependencies.push({
          id: this.nextId('dep'),
          companyId,
          dependentWorkCode: dep.dependent_work_id,
          prerequisiteWorkCode: dep.prerequisite_work_id,
          relationship: dep.relationship
        });
      }

      const importedDecisions: DecisionEntity[] = [];
      for (const dec of payload.decisions) {
        const id = this.nextId('dec');
        const decider = this.employees.get(empIdByCode.get(dec.decider_id)!)!;
        const entity: DecisionEntity = {
          id,
          companyId,
          decisionCode: dec.decision_id,
          occurredAt: dec.timestamp,
          programCode: dec.program_id,
          rootWorkCode: dec.root_work_id,
          deciderEmployeeId: decider.id,
          deciderCode: decider.employeeCode,
          deciderTeam: decider.team,
          decisionType: dec.decision_type,
          status: dec.status,
          visibility: dec.visibility,
          reversesDecisionCode: dec.reverses_id || null,
          decisionText: dec.decision_text
        };
        this.decisions.set(id, entity);
        importedDecisions.push(entity);
      }

      let notificationsMaterialized = 0;
      for (const dec of importedDecisions) {
        if (dec.status === 'Approved') {
          notificationsMaterialized += this.materializeNotifications(companyId, dec);
        }
      }

      return {
        employeesCount: payload.employees.length,
        workItemsCount: payload.workItems.length,
        dependenciesCount: payload.dependencies.length,
        decisionsCount: payload.decisions.length,
        rulesCount: payload.rules.length,
        notificationsMaterialized
      };
    },
    getRippleDataset: async (companyId) => this.buildRippleDatasetSync(companyId),
    listEmployees: async (companyId) =>
      [...this.employees.values()].filter((e) => e.companyId === companyId),
    createEmployee: async (input) => {
      const count = [...this.employees.values()].filter((e) => e.companyId === input.companyId).length;
      const employeeCode = input.employeeCode ?? `EMP-${String(count + 1).padStart(3, '0')}`;
      const dup = [...this.employees.values()].find(
        (e) => e.companyId === input.companyId && e.employeeCode === employeeCode
      );
      if (dup) throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', 'Duplicate employee code');

      let resolvedManagerId: string | null = null;
      if (input.managerId) {
        const mgr = [...this.employees.values()].find(
          (e) =>
            e.companyId === input.companyId &&
            (e.id === input.managerId || e.employeeCode === input.managerId)
        );
        if (!mgr) throw new AppError(404, 'MANAGER_NOT_FOUND', 'Manager not found');
        resolvedManagerId = mgr.id;
      }

      const id = this.nextId('emp');
      const created: EmployeeEntity = {
        id,
        companyId: input.companyId,
        employeeCode,
        userId: null,
        team: input.team,
        role: input.role,
        managerId: resolvedManagerId,
        clearance: input.clearance ?? 'Internal'
      };
      this.employees.set(id, created);
      return created;
    },
    updateEmployee: async (input) => {
      const existing = [...this.employees.values()].find(
        (e) =>
          e.companyId === input.companyId &&
          (e.id === input.employeeKey || e.employeeCode === input.employeeKey)
      );
      if (!existing) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');

      if (input.managerId !== undefined) {
        if (input.managerId === null || input.managerId === '') {
          existing.managerId = null;
        } else {
          const mgr = [...this.employees.values()].find(
            (e) =>
              e.companyId === input.companyId &&
              (e.id === input.managerId || e.employeeCode === input.managerId)
          );
          if (!mgr) throw new AppError(404, 'MANAGER_NOT_FOUND', 'Manager not found');
          let cursor: string | null = mgr.id;
          while (cursor) {
            if (cursor === existing.id) {
              throw new AppError(400, 'INVALID_MANAGER_CYCLE', 'Manager cycle detected');
            }
            cursor = this.employees.get(cursor)?.managerId ?? null;
          }
          existing.managerId = mgr.id;
        }
      }
      if (input.team !== undefined) existing.team = input.team;
      if (input.role !== undefined) existing.role = input.role;
      if (input.clearance !== undefined) existing.clearance = input.clearance;
      return existing;
    },
    listWorkItems: async (companyId) => ({
      workItems: [...this.workItems.values()].filter((w) => w.companyId === companyId),
      dependencies: this.dependencies.filter((d) => d.companyId === companyId)
    }),
    listDecisions: async (companyId) =>
      [...this.decisions.values()].filter((d) => d.companyId === companyId),
    findDecisionByCodeOrId: async (companyId, key) =>
      [...this.decisions.values()].find(
        (d) => d.companyId === companyId && (d.id === key || d.decisionCode === key)
      ) ?? null,
    createDraftDecision: async (input) => {
      const decider = this.employees.get(input.deciderEmployeeId)!;
      const rootWork = [...this.workItems.values()].find(
        (w) =>
          w.companyId === input.companyId &&
          (w.id === input.rootWorkCode || w.workCode === input.rootWorkCode)
      );
      if (!rootWork) throw new AppError(404, 'WORK_ITEM_NOT_FOUND', 'Root work item not found');

      const id = this.nextId('dec');
      const entity: DecisionEntity = {
        id,
        companyId: input.companyId,
        decisionCode: input.decisionCode ?? `D-${this.decisions.size + 1}`,
        occurredAt: new Date().toISOString(),
        programCode: input.programCode,
        rootWorkCode: rootWork.workCode,
        deciderEmployeeId: decider.id,
        deciderCode: decider.employeeCode,
        deciderTeam: decider.team,
        decisionType: input.decisionType,
        status: 'Draft',
        visibility: input.visibility,
        reversesDecisionCode: null,
        decisionText: input.decisionText
      };
      this.decisions.set(id, entity);
      return entity;
    },
    approveDecision: async (companyId, decisionKey) => {
      const dec = await this.workbookRepo.findDecisionByCodeOrId(companyId, decisionKey);
      if (!dec) throw new AppError(404, 'DECISION_NOT_FOUND', 'Decision not found');
      if (dec.status === 'Approved') {
        throw new AppError(409, 'DECISION_ALREADY_APPROVED', 'Already approved');
      }
      dec.status = 'Approved';
      this.materializeNotifications(companyId, dec);
      return dec;
    },
    createAndApproveReversal: async (input) => {
      const target = await this.workbookRepo.findDecisionByCodeOrId(
        input.companyId,
        input.targetDecisionKey
      );
      if (!target) throw new AppError(404, 'DECISION_NOT_FOUND', 'Target decision not found');
      if (target.status !== 'Approved') {
        throw new AppError(409, 'CANNOT_REVERSE_DRAFT', 'Cannot reverse draft');
      }
      const decider = this.employees.get(input.deciderEmployeeId)!;
      const id = this.nextId('dec');
      const rev: DecisionEntity = {
        id,
        companyId: input.companyId,
        decisionCode: input.decisionCode ?? `R-${this.decisions.size + 1}`,
        occurredAt: new Date().toISOString(),
        programCode: target.programCode,
        rootWorkCode: target.rootWorkCode,
        deciderEmployeeId: decider.id,
        deciderCode: decider.employeeCode,
        deciderTeam: decider.team,
        decisionType: 'Reverse',
        status: 'Approved',
        visibility: input.visibility ?? target.visibility,
        reversesDecisionCode: target.decisionCode,
        decisionText: input.decisionText
      };
      this.decisions.set(id, rev);
      this.materializeNotifications(input.companyId, rev);
      return rev;
    },
    listNotificationsForEmployee: async (companyId, employeeId) =>
      this.notifications.filter(
        (n) => n.companyId === companyId && n.recipientEmployeeId === employeeId
      )
  };

  extensionRepo: WorkspaceExtensionRepository = {
    listRoleSeats: async (companyId) =>
      [...this.roleSeats.values()].filter((s) => s.companyId === companyId),
    createRoleSeat: async (input: {
      companyId: string;
      seatCode: string;
      seatType: RoleSeatType;
      roleLabel?: string | null;
      activeUserId: string | null;
      activeEmployeeId: string | null;
    }) => {
      if (input.activeUserId) {
        const company = this.companies.get(input.companyId);
        const memberEmp = [...this.employees.values()].find(
          (e) => e.companyId === input.companyId && e.userId === input.activeUserId
        );
        if (!memberEmp && company?.adminUserId !== input.activeUserId) {
          throw new AppError(403, 'FORBIDDEN_TENANT_ACCESS', 'User not in company');
        }
      }
      if (input.activeEmployeeId) {
        const emp = this.employees.get(input.activeEmployeeId);
        if (!emp || emp.companyId !== input.companyId) {
          throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found in company');
        }
      }
      const id = this.nextId('seat');
      const seat: RoleSeatEntity = {
        id,
        companyId: input.companyId,
        seatCode: input.seatCode,
        seatType: input.seatType,
        roleLabel: input.roleLabel ?? null,
        activeUserId: input.activeUserId,
        activeEmployeeId: input.activeEmployeeId,
        assignedTeams: []
      };
      this.roleSeats.set(id, seat);
      return seat;
    },
    findRoleSeatsForUser: async (companyId, userId) =>
      [...this.roleSeats.values()].filter(
        (s) => s.companyId === companyId && s.activeUserId === userId
      ),
    assignTeamsToSeat: async (companyId, seatId, teams) => {
      const seat = this.roleSeats.get(seatId);
      if (!seat || seat.companyId !== companyId) {
        throw new AppError(404, 'ROLE_SEAT_NOT_FOUND', 'Role seat not found');
      }
      seat.assignedTeams = [...new Set(teams)];
      return seat;
    },
    handoffRoleSeat: async (companyId, seatId, successorUserId, successorEmployeeId) => {
      const seat = this.roleSeats.get(seatId);
      if (!seat || seat.companyId !== companyId) {
        throw new AppError(404, 'ROLE_SEAT_NOT_FOUND', 'Role seat not found');
      }
      const company = this.companies.get(companyId);
      const memberEmp = [...this.employees.values()].find(
        (e) => e.companyId === companyId && e.userId === successorUserId
      );
      if (!memberEmp && company?.adminUserId !== successorUserId) {
        throw new AppError(403, 'FORBIDDEN_TENANT_ACCESS', 'Successor user not in company');
      }
      if (successorEmployeeId) {
        const emp = this.employees.get(successorEmployeeId);
        if (!emp || emp.companyId !== companyId) {
          throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Successor employee not in company');
        }
      }
      seat.activeUserId = successorUserId;
      seat.activeEmployeeId = successorEmployeeId ?? memberEmp?.id ?? null;
      return seat;
    },
    listWorkExecutionProgress: async (companyId) =>
      [...this.progressByWorkCode.values()].filter((p) => p.companyId === companyId),
    upsertWorkExecutionProgress: async (input: {
      companyId: string;
      workCodeOrId: string;
      progressState: ExecutionProgressState;
      progressPercent: number;
      note: string | null;
      lastDecisionId: string | null;
      updatedByEmployeeId: string;
    }) => {
      const workItem = [...this.workItems.values()].find(
        (w) => w.companyId === input.companyId && w.workCode === input.workCodeOrId
      )!;
      if (input.lastDecisionId) {
        const dec = [...this.decisions.values()].find(
          (d) =>
            d.companyId === input.companyId &&
            (d.id === input.lastDecisionId || d.decisionCode === input.lastDecisionId)
        );
        if (!dec) {
          throw new AppError(404, 'DECISION_NOT_FOUND', 'Decision not found in company');
        }
      }
      const actor = this.employees.get(input.updatedByEmployeeId)!;
      const row: WorkExecutionProgressEntity = {
        id: this.nextId('prog'),
        companyId: input.companyId,
        workItemId: workItem.id,
        workCode: workItem.workCode,
        team: workItem.team,
        lastDecisionId: input.lastDecisionId,
        progressState: input.progressState,
        progressPercent: input.progressPercent,
        note: input.note,
        updatedByEmployeeId: actor.id,
        updatedByEmployeeCode: actor.employeeCode,
        updatedAt: new Date().toISOString()
      };
      this.progressByWorkCode.set(`${input.companyId}:${workItem.workCode}`, row);
      return row;
    }
  };
}
