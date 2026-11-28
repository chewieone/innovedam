import type { PrismaClient, Prisma } from '@prisma/client';
import type {
  Clearance,
  DecisionStatus,
  OnboardingStatus,
  WorkbookPayload
} from '@innovedam/shared';
import { AppError } from '../middleware/errorHandler.js';
import { computeDecisionRipple, type RippleDataset } from '../services/rippleEngine.js';
import type {
  AuditLogEntity,
  AuditLogRepository,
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
} from './ports.js';

function parseWorkbookTimestamp(raw: string): Date {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00+05:30`);
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed.replace(' ', 'T')}+05:30`);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'INVALID_TIMESTAMP', `Invalid timestamp or date: ${raw}`);
  }
  return parsed;
}

function slugifyCompanyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'company';
}

function toEmployeeEntity(row: {
  id: string;
  companyId: string;
  employeeCode: string;
  userId: string | null;
  team: string;
  role: string;
  managerId: string | null;
  clearance: 'Internal' | 'Confidential';
}): EmployeeEntity {
  return {
    id: row.id,
    companyId: row.companyId,
    employeeCode: row.employeeCode,
    userId: row.userId,
    team: row.team,
    role: row.role,
    managerId: row.managerId,
    clearance: row.clearance
  };
}

function toOnboardingEntity(row: {
  id: string;
  companyId: string;
  userId: string;
  requestedTeam: string;
  requestedRole: string;
  targetManagerId: string | null;
  claimedEmployeeId: string | null;
  status: OnboardingStatus;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  user?: { email: string; fullName: string };
}): OnboardingRequestEntity {
  return {
    id: row.id,
    companyId: row.companyId,
    userId: row.userId,
    userEmail: row.user?.email,
    userFullName: row.user?.fullName,
    requestedTeam: row.requestedTeam,
    requestedRole: row.requestedRole,
    targetManagerId: row.targetManagerId,
    claimedEmployeeId: row.claimedEmployeeId,
    status: row.status,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString()
  };
}

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string): Promise<UserEntity | null> {
    const row = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() }
    });
    return row
      ? {
          id: row.id,
          email: row.email,
          fullName: row.fullName,
          passwordHash: row.passwordHash,
          isDemo: row.isDemo
        }
      : null;
  }

  async findUserById(id: string): Promise<UserEntity | null> {
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row
      ? {
          id: row.id,
          email: row.email,
          fullName: row.fullName,
          passwordHash: row.passwordHash,
          isDemo: row.isDemo
        }
      : null;
  }

  async createUser(input: {
    email: string;
    fullName: string;
    passwordHash: string;
    isDemo?: boolean;
  }): Promise<UserEntity> {
    const row = await this.prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        isDemo: input.isDemo ?? false
      }
    });
    return {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      passwordHash: row.passwordHash,
      isDemo: row.isDemo
    };
  }

  async listMembershipsForUser(userId: string): Promise<MembershipContext[]> {
    const [adminCompanies, employeeLinks, onboardingRequests] = await Promise.all([
      this.prisma.company.findMany({ where: { adminUserId: userId } }),
      this.prisma.employee.findMany({
        where: { userId },
        include: { company: true }
      }),
      this.prisma.onboardingRequest.findMany({
        where: { userId },
        include: { company: true },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    const byCompany = new Map<string, MembershipContext>();

    for (const c of adminCompanies) {
      byCompany.set(c.id, {
        company: {
          id: c.id,
          name: c.name,
          slug: c.slug,
          adminUserId: c.adminUserId,
          createdAt: c.createdAt.toISOString()
        },
        isAdmin: true,
        employee: null,
        latestOnboardingRequest: null
      });
    }

    for (const emp of employeeLinks) {
      const existing = byCompany.get(emp.companyId);
      const company: CompanyEntity = existing?.company ?? {
        id: emp.company.id,
        name: emp.company.name,
        slug: emp.company.slug,
        adminUserId: emp.company.adminUserId,
        createdAt: emp.company.createdAt.toISOString()
      };
      byCompany.set(emp.companyId, {
        company,
        isAdmin: existing?.isAdmin ?? company.adminUserId === userId,
        employee: toEmployeeEntity(emp),
        latestOnboardingRequest: existing?.latestOnboardingRequest ?? null
      });
    }

    for (const reqRow of onboardingRequests) {
      const existing = byCompany.get(reqRow.companyId);
      if (existing?.latestOnboardingRequest) continue;
      const company: CompanyEntity = existing?.company ?? {
        id: reqRow.company.id,
        name: reqRow.company.name,
        slug: reqRow.company.slug,
        adminUserId: reqRow.company.adminUserId,
        createdAt: reqRow.company.createdAt.toISOString()
      };
      byCompany.set(reqRow.companyId, {
        company,
        isAdmin: existing?.isAdmin ?? company.adminUserId === userId,
        employee: existing?.employee ?? null,
        latestOnboardingRequest: toOnboardingEntity(reqRow)
      });
    }

    return [...byCompany.values()];
  }
}

export class PrismaCompanyRepository implements CompanyRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listCompanies(): Promise<CompanyEntity[]> {
    const rows = await this.prisma.company.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      adminUserId: c.adminUserId,
      createdAt: c.createdAt.toISOString()
    }));
  }

  async listCompaniesForUser(userId: string): Promise<CompanyEntity[]> {
    const rows = await this.prisma.company.findMany({
      where: {
        OR: [
          { adminUserId: userId },
          { employees: { some: { userId } } },
          { onboardingRequests: { some: { userId } } }
        ]
      },
      orderBy: { createdAt: 'desc' }
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      adminUserId: c.adminUserId,
      createdAt: c.createdAt.toISOString()
    }));
  }

  async findCompanyById(companyId: string): Promise<CompanyEntity | null> {
    const c = await this.prisma.company.findUnique({ where: { id: companyId } });
    return c
      ? {
          id: c.id,
          name: c.name,
          slug: c.slug,
          adminUserId: c.adminUserId,
          createdAt: c.createdAt.toISOString()
        }
      : null;
  }

  async getMembershipContext(
    companyId: string,
    userId: string
  ): Promise<MembershipContext | null> {
    const company = await this.findCompanyById(companyId);
    if (!company) return null;

    const [employee, latestReq] = await Promise.all([
      this.prisma.employee.findFirst({ where: { companyId, userId } }),
      this.prisma.onboardingRequest.findFirst({
        where: { companyId, userId },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    return {
      company,
      isAdmin: company.adminUserId === userId,
      employee: employee ? toEmployeeEntity(employee) : null,
      latestOnboardingRequest: latestReq ? toOnboardingEntity(latestReq) : null
    };
  }

  async createCompanyWithAdmin(input: {
    name: string;
    slug: string;
    adminUserId: string;
    adminTeam: string;
    adminClearance: Clearance;
  }): Promise<{ company: CompanyEntity; adminEmployee: EmployeeEntity }> {
    const baseSlug = slugifyCompanyName(input.slug || input.name);
    const existingSlug = await this.prisma.company.findUnique({ where: { slug: baseSlug } });
    if (existingSlug) {
      throw new AppError(409, 'COMPANY_SLUG_EXISTS', `Company slug "${baseSlug}" already exists`);
    }

    return this.prisma.$transaction(async (tx) => {
      const companyRow = await tx.company.create({
        data: {
          name: input.name,
          slug: baseSlug,
          adminUserId: input.adminUserId
        }
      });

      const empRow = await tx.employee.create({
        data: {
          companyId: companyRow.id,
          employeeCode: 'ADMIN-01',
          userId: input.adminUserId,
          team: input.adminTeam,
          role: 'Manager',
          clearance: input.adminClearance
        }
      });

      return {
        company: {
          id: companyRow.id,
          name: companyRow.name,
          slug: companyRow.slug,
          adminUserId: companyRow.adminUserId,
          createdAt: companyRow.createdAt.toISOString()
        },
        adminEmployee: toEmployeeEntity(empRow)
      };
    });
  }
}

export class PrismaOnboardingRepository implements OnboardingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createRequest(input: {
    companyId: string;
    userId: string;
    requestedTeam: string;
    requestedRole: string;
    targetManagerCode?: string;
    claimedEmployeeCode?: string;
  }): Promise<OnboardingRequestEntity> {
    const existingEmp = await this.prisma.employee.findFirst({
      where: { companyId: input.companyId, userId: input.userId }
    });
    if (existingEmp) {
      throw new AppError(409, 'ALREADY_MEMBER', 'You are already an approved member of this company');
    }

    const pending = await this.prisma.onboardingRequest.findFirst({
      where: { companyId: input.companyId, userId: input.userId, status: 'Pending' }
    });
    if (pending) {
      throw new AppError(409, 'REQUEST_ALREADY_PENDING', 'An onboarding request is already pending');
    }

    let targetManagerId: string | null = null;
    if (input.targetManagerCode) {
      const mgr = await this.prisma.employee.findFirst({
        where: {
          companyId: input.companyId,
          OR: [{ id: input.targetManagerCode }, { employeeCode: input.targetManagerCode }]
        }
      });
      if (!mgr) {
        throw new AppError(404, 'MANAGER_NOT_FOUND', `Manager ${input.targetManagerCode} not found`);
      }
      targetManagerId = mgr.id;
    }

    let claimedEmployeeId: string | null = null;
    if (input.claimedEmployeeCode) {
      const slot = await this.prisma.employee.findUnique({
        where: {
          companyId_employeeCode: {
            companyId: input.companyId,
            employeeCode: input.claimedEmployeeCode
          }
        }
      });
      if (!slot) {
        throw new AppError(404, 'EMPLOYEE_NOT_FOUND', `Employee slot ${input.claimedEmployeeCode} not found`);
      }
      if (slot.userId) {
        throw new AppError(409, 'EMPLOYEE_SLOT_CLAIMED', `Employee slot ${input.claimedEmployeeCode} is already linked`);
      }
      claimedEmployeeId = slot.id;
      if (!targetManagerId && slot.managerId) {
        targetManagerId = slot.managerId;
      }
    }

    const created = await this.prisma.onboardingRequest.create({
      data: {
        companyId: input.companyId,
        userId: input.userId,
        requestedTeam: input.requestedTeam,
        requestedRole: input.requestedRole,
        targetManagerId,
        claimedEmployeeId,
        status: 'Pending'
      },
      include: { user: { select: { email: true, fullName: true } } }
    });

    return toOnboardingEntity(created);
  }

  async listRequests(
    companyId: string,
    status?: OnboardingStatus
  ): Promise<OnboardingRequestEntity[]> {
    const rows = await this.prisma.onboardingRequest.findMany({
      where: { companyId, ...(status ? { status } : {}) },
      include: { user: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' }
    });
    return rows.map(toOnboardingEntity);
  }

  async findRequestById(
    companyId: string,
    requestId: string
  ): Promise<OnboardingRequestEntity | null> {
    const row = await this.prisma.onboardingRequest.findFirst({
      where: { id: requestId, companyId },
      include: { user: { select: { email: true, fullName: true } } }
    });
    return row ? toOnboardingEntity(row) : null;
  }

  async reviewRequest(input: {
    companyId: string;
    requestId: string;
    reviewerUserId: string;
    decision: 'Approved' | 'Rejected';
    clearance?: Clearance;
    linkEmployeeCode?: string;
    assignedRole?: string;
    assignedTeam?: string;
  }): Promise<{ request: OnboardingRequestEntity; employee: EmployeeEntity | null }> {
    return this.prisma.$transaction(async (tx) => {
      const reqRow = await tx.onboardingRequest.findFirst({
        where: { id: input.requestId, companyId: input.companyId },
        include: { user: { select: { email: true, fullName: true } } }
      });
      if (!reqRow) {
        throw new AppError(404, 'ONBOARDING_REQUEST_NOT_FOUND', 'Onboarding request not found');
      }
      if (reqRow.status !== 'Pending') {
        throw new AppError(409, 'REQUEST_ALREADY_REVIEWED', 'Onboarding request has already been reviewed');
      }

      if (input.decision === 'Rejected') {
        const updated = await tx.onboardingRequest.update({
          where: { id: reqRow.id },
          data: {
            status: 'Rejected',
            reviewedByUserId: input.reviewerUserId,
            reviewedAt: new Date()
          },
          include: { user: { select: { email: true, fullName: true } } }
        });
        return { request: toOnboardingEntity(updated), employee: null };
      }

      let linkedEmployee;
      const targetCode = input.linkEmployeeCode;
      if (targetCode) {
        const slot = await tx.employee.findUnique({
          where: {
            companyId_employeeCode: { companyId: input.companyId, employeeCode: targetCode }
          }
        });
        if (!slot) {
          throw new AppError(404, 'EMPLOYEE_NOT_FOUND', `Employee ${targetCode} not found`);
        }
        if (slot.userId) {
          throw new AppError(409, 'EMPLOYEE_SLOT_CLAIMED', `Employee ${targetCode} is already linked`);
        }
        linkedEmployee = await tx.employee.update({
          where: { id: slot.id },
          data: {
            userId: reqRow.userId,
            ...(input.clearance ? { clearance: input.clearance } : {})
          }
        });
      } else if (reqRow.claimedEmployeeId) {
        const slot = await tx.employee.findUnique({ where: { id: reqRow.claimedEmployeeId } });
        if (!slot || slot.userId) {
          throw new AppError(409, 'EMPLOYEE_SLOT_CLAIMED', 'Claimed employee slot is no longer available');
        }
        linkedEmployee = await tx.employee.update({
          where: { id: slot.id },
          data: {
            userId: reqRow.userId,
            ...(input.clearance ? { clearance: input.clearance } : {})
          }
        });
      } else {
        const count = await tx.employee.count({ where: { companyId: input.companyId } });
        const generatedCode = `EMP-${String(count + 1).padStart(3, '0')}`;
        linkedEmployee = await tx.employee.create({
          data: {
            companyId: input.companyId,
            employeeCode: generatedCode,
            userId: reqRow.userId,
            team: input.assignedTeam ?? reqRow.requestedTeam,
            role: input.assignedRole ?? reqRow.requestedRole,
            managerId: reqRow.targetManagerId,
            clearance: input.clearance ?? 'Internal'
          }
        });
      }

      const updatedReq = await tx.onboardingRequest.update({
        where: { id: reqRow.id },
        data: {
          status: 'Approved',
          claimedEmployeeId: linkedEmployee.id,
          reviewedByUserId: input.reviewerUserId,
          reviewedAt: new Date()
        },
        include: { user: { select: { email: true, fullName: true } } }
      });

      return {
        request: toOnboardingEntity(updatedReq),
        employee: toEmployeeEntity(linkedEmployee)
      };
    });
  }
}

export class PrismaWorkbookRepository implements WorkbookRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private async loadRippleDatasetTx(
    tx: Prisma.TransactionClient | PrismaClient,
    companyId: string
  ): Promise<RippleDataset | null> {
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!company) return null;

    const [employees, workItems, dependencies, decisions] = await Promise.all([
      tx.employee.findMany({ where: { companyId } }),
      tx.workItem.findMany({ where: { companyId }, include: { owner: true } }),
      tx.dependency.findMany({
        where: { companyId },
        include: { dependentWork: true, prerequisiteWork: true }
      }),
      tx.decision.findMany({
        where: { companyId },
        include: { rootWork: true, decider: true, reversesDecision: true }
      })
    ]);

    const empCodeById = new Map(employees.map((e) => [e.id, e.employeeCode]));

    return {
      employees: employees.map((e) => ({
        employeeId: e.employeeCode,
        team: e.team,
        role: e.role,
        managerId: e.managerId ? (empCodeById.get(e.managerId) ?? null) : null,
        clearance: e.clearance
      })),
      workItems: workItems.map((w) => ({
        workId: w.workCode,
        programId: w.programCode,
        deliverable: w.deliverable,
        ownerId: w.owner.employeeCode,
        team: w.team,
        status: w.status,
        dueDate: w.dueDate.toISOString().slice(0, 10),
        visibility: w.visibility
      })),
      dependencies: dependencies.map((d) => ({
        dependentWorkId: d.dependentWork.workCode,
        prerequisiteWorkId: d.prerequisiteWork.workCode,
        relationship: d.relationship
      })),
      decisions: decisions.map((d) => ({
        decisionId: d.decisionCode,
        timestamp: d.occurredAt.toISOString(),
        programId: d.programCode,
        rootWorkId: d.rootWork.workCode,
        deciderId: d.decider.employeeCode,
        deciderTeam: d.decider.team,
        decisionType: d.decisionType,
        status: d.status,
        visibility: d.visibility,
        reversesId: d.reversesDecision?.decisionCode ?? null,
        decisionText: d.decisionText
      }))
    };
  }

  private async persistNotificationsForDecisionTx(
    tx: Prisma.TransactionClient,
    companyId: string,
    dataset: RippleDataset,
    decisionDbId: string,
    decisionCode: string
  ): Promise<number> {
    // Compute with Confidential viewer only to obtain full recipient list;
    // rippleEngine ensures Internal recipients still receive R4-safe safeActionContext!
    const ripple = computeDecisionRipple(dataset, decisionCode, 'Confidential');
    if (!ripple.triggered) return 0;

    const [employees, workItems] = await Promise.all([
      tx.employee.findMany({ where: { companyId } }),
      tx.workItem.findMany({ where: { companyId } })
    ]);
    const empIdByCode = new Map(employees.map((e) => [e.employeeCode, e.id]));
    const workIdByCode = new Map(workItems.map((w) => [w.workCode, w.id]));

    let createdCount = 0;
    for (const ownerNotif of ripple.notifiedOwners) {
      const recipientDbId = empIdByCode.get(ownerNotif.recipientEmployeeId);
      if (!recipientDbId) continue;

      const notifRow = await tx.impactNotification.upsert({
        where: {
          decisionId_recipientEmployeeId: {
            decisionId: decisionDbId,
            recipientEmployeeId: recipientDbId
          }
        },
        update: {
          actionState: ownerNotif.actionState,
          safeContextSummary: ownerNotif.safeActionContext
        },
        create: {
          companyId,
          decisionId: decisionDbId,
          recipientEmployeeId: recipientDbId,
          actionState: ownerNotif.actionState,
          safeContextSummary: ownerNotif.safeActionContext
        }
      });

      await tx.impactNotificationItem.deleteMany({ where: { notificationId: notifRow.id } });
      for (const workCode of ownerNotif.affectedOpenWorkIds) {
        const workDbId = workIdByCode.get(workCode);
        if (!workDbId) continue;
        await tx.impactNotificationItem.create({
          data: { notificationId: notifRow.id, workItemId: workDbId }
        });
      }
      createdCount += 1;
    }

    // R5: when reversing an existing approved decision, mark prior notifications for the reversed decision as Withdrawn_Review
    if (ripple.actionState === 'Withdrawn_Review' && ripple.reversedDecisionId) {
      const targetDec = await tx.decision.findUnique({
        where: { companyId_decisionCode: { companyId, decisionCode: ripple.reversedDecisionId } }
      });
      if (targetDec) {
        await tx.impactNotification.updateMany({
          where: { companyId, decisionId: targetDec.id },
          data: { actionState: 'Withdrawn_Review' }
        });
      }
    }

    return createdCount;
  }

  async replaceCompanyDataset(
    companyId: string,
    payload: WorkbookPayload
  ): Promise<ImportSummary> {
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId } });
      if (!company) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
      }

      // Remove existing workbook data for clean re-import
      await tx.impactNotificationItem.deleteMany({
        where: { notification: { companyId } }
      });
      await tx.impactNotification.deleteMany({ where: { companyId } });
      await tx.decision.deleteMany({ where: { companyId } });
      await tx.dependency.deleteMany({ where: { companyId } });
      await tx.workItem.deleteMany({ where: { companyId } });
      await tx.onboardingRequest.updateMany({
        where: { companyId },
        data: { targetManagerId: null, claimedEmployeeId: null }
      });
      await tx.employee.deleteMany({ where: { companyId } });
      await tx.workbookRule.deleteMany({ where: { companyId } });

      // Pass 1: Employees
      const empIdByCode = new Map<string, string>();
      for (const emp of payload.employees) {
        const created = await tx.employee.create({
          data: {
            companyId,
            employeeCode: emp.employee_id,
            team: emp.team,
            role: emp.role,
            clearance: emp.clearance
          }
        });
        empIdByCode.set(emp.employee_id, created.id);
      }

      // Pass 2: Manager self-FKs
      for (const emp of payload.employees) {
        if (emp.manager_id && empIdByCode.has(emp.manager_id)) {
          await tx.employee.update({
            where: { id: empIdByCode.get(emp.employee_id)! },
            data: { managerId: empIdByCode.get(emp.manager_id)! }
          });
        }
      }

      // Work items
      const workIdByCode = new Map<string, string>();
      for (const item of payload.workItems) {
        const ownerDbId = empIdByCode.get(item.owner_id)!;
        const created = await tx.workItem.create({
          data: {
            companyId,
            workCode: item.work_id,
            programCode: item.program_id,
            deliverable: item.deliverable,
            ownerId: ownerDbId,
            team: item.team,
            status: item.status,
            dueDate: parseWorkbookTimestamp(item.due_date),
            visibility: item.visibility
          }
        });
        workIdByCode.set(item.work_id, created.id);
      }

      // Dependencies
      for (const dep of payload.dependencies) {
        await tx.dependency.create({
          data: {
            companyId,
            dependentWorkId: workIdByCode.get(dep.dependent_work_id)!,
            prerequisiteWorkId: workIdByCode.get(dep.prerequisite_work_id)!,
            relationship: dep.relationship
          }
        });
      }

      // Decisions pass 1 & pass 2 (reverses_decision_id)
      const decIdByCode = new Map<string, string>();
      for (const dec of payload.decisions) {
        const created = await tx.decision.create({
          data: {
            companyId,
            decisionCode: dec.decision_id,
            occurredAt: parseWorkbookTimestamp(dec.timestamp),
            programCode: dec.program_id,
            rootWorkId: workIdByCode.get(dec.root_work_id)!,
            deciderId: empIdByCode.get(dec.decider_id)!,
            decisionType: dec.decision_type,
            status: dec.status,
            visibility: dec.visibility,
            decisionText: dec.decision_text
          }
        });
        decIdByCode.set(dec.decision_id, created.id);
      }

      for (const dec of payload.decisions) {
        if (dec.reverses_id && decIdByCode.has(dec.reverses_id)) {
          await tx.decision.update({
            where: { id: decIdByCode.get(dec.decision_id)! },
            data: { reversesDecisionId: decIdByCode.get(dec.reverses_id)! }
          });
        }
      }

      // Rules
      for (const rule of payload.rules) {
        await tx.workbookRule.create({
          data: {
            companyId,
            ruleCode: rule.rule,
            description: rule.description
          }
        });
      }

      // Materialize notifications for Approved decisions (R1-R5)
      const dataset = await this.loadRippleDatasetTx(tx, companyId);
      let notificationsMaterialized = 0;
      if (dataset) {
        for (const dec of payload.decisions) {
          if (dec.status === 'Approved') {
            notificationsMaterialized += await this.persistNotificationsForDecisionTx(
              tx,
              companyId,
              dataset,
              decIdByCode.get(dec.decision_id)!,
              dec.decision_id
            );
          }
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
    });
  }

  async getRippleDataset(companyId: string): Promise<RippleDataset | null> {
    return this.loadRippleDatasetTx(this.prisma, companyId);
  }

  async listEmployees(companyId: string): Promise<EmployeeEntity[]> {
    const rows = await this.prisma.employee.findMany({
      where: { companyId },
      orderBy: { employeeCode: 'asc' }
    });
    return rows.map(toEmployeeEntity);
  }

  private async resolveManagerIdTx(
    tx: Prisma.TransactionClient,
    companyId: string,
    managerRef: string | null | undefined,
    selfEmployeeId?: string
  ): Promise<string | null | undefined> {
    if (managerRef === undefined) return undefined;
    if (managerRef === null || managerRef === '') return null;

    const manager = await tx.employee.findFirst({
      where: { companyId, OR: [{ id: managerRef }, { employeeCode: managerRef }] }
    });
    if (!manager) {
      throw new AppError(404, 'MANAGER_NOT_FOUND', `Manager ${managerRef} not found in company`);
    }

    if (selfEmployeeId) {
      let cursorId: string | null = manager.id;
      const visited = new Set<string>();
      while (cursorId) {
        if (cursorId === selfEmployeeId) {
          throw new AppError(400, 'INVALID_MANAGER_CYCLE', 'Manager assignment would create a reporting cycle');
        }
        if (visited.has(cursorId)) break;
        visited.add(cursorId);
        const node: { managerId: string | null } | null = await tx.employee.findUnique({
          where: { id: cursorId },
          select: { managerId: true }
        });
        cursorId = node?.managerId ?? null;
      }
    }

    return manager.id;
  }

  async createEmployee(input: {
    companyId: string;
    employeeCode?: string;
    team: string;
    role: string;
    managerId?: string | null;
    clearance?: Clearance;
  }): Promise<EmployeeEntity> {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.employee.count({ where: { companyId: input.companyId } });
      const employeeCode = input.employeeCode ?? `EMP-${String(count + 1).padStart(3, '0')}`;

      const existing = await tx.employee.findUnique({
        where: {
          companyId_employeeCode: { companyId: input.companyId, employeeCode }
        }
      });
      if (existing) {
        throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', `Employee code "${employeeCode}" already exists`);
      }

      const resolvedManagerId = await this.resolveManagerIdTx(
        tx,
        input.companyId,
        input.managerId ?? null
      );

      const created = await tx.employee.create({
        data: {
          companyId: input.companyId,
          employeeCode,
          team: input.team,
          role: input.role,
          managerId: resolvedManagerId ?? null,
          clearance: input.clearance ?? 'Internal'
        }
      });
      return toEmployeeEntity(created);
    });
  }

  async updateEmployee(input: {
    companyId: string;
    employeeKey: string;
    team?: string;
    role?: string;
    managerId?: string | null;
    clearance?: Clearance;
  }): Promise<EmployeeEntity> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.employee.findFirst({
        where: {
          companyId: input.companyId,
          OR: [{ id: input.employeeKey }, { employeeCode: input.employeeKey }]
        }
      });
      if (!existing) {
        throw new AppError(404, 'EMPLOYEE_NOT_FOUND', `Employee ${input.employeeKey} not found`);
      }

      const resolvedManagerId = await this.resolveManagerIdTx(
        tx,
        input.companyId,
        input.managerId,
        existing.id
      );

      const updated = await tx.employee.update({
        where: { id: existing.id },
        data: {
          ...(input.team !== undefined ? { team: input.team } : {}),
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(resolvedManagerId !== undefined ? { managerId: resolvedManagerId } : {}),
          ...(input.clearance !== undefined ? { clearance: input.clearance } : {})
        }
      });
      return toEmployeeEntity(updated);
    });
  }

  async listWorkItems(companyId: string): Promise<{
    workItems: WorkItemEntity[];
    dependencies: DependencyEntity[];
  }> {
    const [workRows, depRows] = await Promise.all([
      this.prisma.workItem.findMany({
        where: { companyId },
        include: { owner: true },
        orderBy: { workCode: 'asc' }
      }),
      this.prisma.dependency.findMany({
        where: { companyId },
        include: { dependentWork: true, prerequisiteWork: true }
      })
    ]);

    return {
      workItems: workRows.map((w) => ({
        id: w.id,
        companyId: w.companyId,
        workCode: w.workCode,
        programCode: w.programCode,
        deliverable: w.deliverable,
        ownerId: w.ownerId,
        ownerCode: w.owner.employeeCode,
        team: w.team,
        status: w.status,
        dueDate: w.dueDate.toISOString().slice(0, 10),
        visibility: w.visibility
      })),
      dependencies: depRows.map((d) => ({
        id: d.id,
        companyId: d.companyId,
        dependentWorkCode: d.dependentWork.workCode,
        prerequisiteWorkCode: d.prerequisiteWork.workCode,
        relationship: d.relationship
      }))
    };
  }

  private mapDecisionRow(d: {
    id: string;
    companyId: string;
    decisionCode: string;
    occurredAt: Date;
    programCode: string;
    decisionType: string;
    status: DecisionStatus;
    visibility: Clearance;
    decisionText: string;
    rootWork: { workCode: string };
    decider: { id: string; employeeCode: string; team: string };
    reversesDecision: { decisionCode: string } | null;
  }): DecisionEntity {
    return {
      id: d.id,
      companyId: d.companyId,
      decisionCode: d.decisionCode,
      occurredAt: d.occurredAt.toISOString(),
      programCode: d.programCode,
      rootWorkCode: d.rootWork.workCode,
      deciderEmployeeId: d.decider.id,
      deciderCode: d.decider.employeeCode,
      deciderTeam: d.decider.team,
      decisionType: d.decisionType,
      status: d.status,
      visibility: d.visibility,
      reversesDecisionCode: d.reversesDecision?.decisionCode ?? null,
      decisionText: d.decisionText
    };
  }

  async listDecisions(companyId: string): Promise<DecisionEntity[]> {
    const rows = await this.prisma.decision.findMany({
      where: { companyId },
      include: { rootWork: true, decider: true, reversesDecision: true },
      orderBy: { occurredAt: 'desc' }
    });
    return rows.map((d) => this.mapDecisionRow(d));
  }

  async findDecisionByCodeOrId(
    companyId: string,
    decisionKey: string
  ): Promise<DecisionEntity | null> {
    const row = await this.prisma.decision.findFirst({
      where: {
        companyId,
        OR: [{ id: decisionKey }, { decisionCode: decisionKey }]
      },
      include: { rootWork: true, decider: true, reversesDecision: true }
    });
    return row ? this.mapDecisionRow(row) : null;
  }

  async createDraftDecision(input: {
    companyId: string;
    decisionCode?: string;
    programCode: string;
    rootWorkCode: string;
    deciderEmployeeId: string;
    decisionType: string;
    visibility: Clearance;
    decisionText: string;
  }): Promise<DecisionEntity> {
    const rootWork = await this.prisma.workItem.findFirst({
      where: {
        companyId: input.companyId,
        OR: [{ id: input.rootWorkCode }, { workCode: input.rootWorkCode }]
      }
    });
    if (!rootWork) {
      throw new AppError(404, 'WORK_ITEM_NOT_FOUND', `Root work item ${input.rootWorkCode} not found`);
    }

    const count = await this.prisma.decision.count({ where: { companyId: input.companyId } });
    const decisionCode = input.decisionCode ?? `D-${String(count + 1).padStart(3, '0')}`;

    const created = await this.prisma.decision.create({
      data: {
        companyId: input.companyId,
        decisionCode,
        occurredAt: new Date(),
        programCode: input.programCode,
        rootWorkId: rootWork.id,
        deciderId: input.deciderEmployeeId,
        decisionType: input.decisionType,
        status: 'Draft',
        visibility: input.visibility,
        decisionText: input.decisionText
      },
      include: { rootWork: true, decider: true, reversesDecision: true }
    });

    return this.mapDecisionRow(created);
  }

  async approveDecision(companyId: string, decisionKey: string): Promise<DecisionEntity> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.decision.findFirst({
        where: { companyId, OR: [{ id: decisionKey }, { decisionCode: decisionKey }] }
      });
      if (!existing) {
        throw new AppError(404, 'DECISION_NOT_FOUND', `Decision ${decisionKey} not found`);
      }
      if (existing.status === 'Approved') {
        throw new AppError(409, 'DECISION_ALREADY_APPROVED', 'Decision is already approved');
      }

      const updated = await tx.decision.update({
        where: { id: existing.id },
        data: { status: 'Approved' },
        include: { rootWork: true, decider: true, reversesDecision: true }
      });

      const dataset = await this.loadRippleDatasetTx(tx, companyId);
      if (dataset) {
        await this.persistNotificationsForDecisionTx(
          tx,
          companyId,
          dataset,
          updated.id,
          updated.decisionCode
        );
      }

      return this.mapDecisionRow(updated);
    });
  }

  async createAndApproveReversal(input: {
    companyId: string;
    targetDecisionKey: string;
    deciderEmployeeId: string;
    decisionCode?: string;
    decisionText: string;
    visibility?: Clearance;
  }): Promise<DecisionEntity> {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.decision.findFirst({
        where: {
          companyId: input.companyId,
          OR: [{ id: input.targetDecisionKey }, { decisionCode: input.targetDecisionKey }]
        }
      });
      if (!target) {
        throw new AppError(404, 'DECISION_NOT_FOUND', `Decision ${input.targetDecisionKey} not found`);
      }
      if (target.status !== 'Approved') {
        throw new AppError(
          409,
          'CANNOT_REVERSE_DRAFT',
          'Only Approved decisions can be reversed under R1/R5'
        );
      }

      const count = await tx.decision.count({ where: { companyId: input.companyId } });
      const decisionCode = input.decisionCode ?? `R-${String(count + 1).padStart(3, '0')}`;

      const reversal = await tx.decision.create({
        data: {
          companyId: input.companyId,
          decisionCode,
          occurredAt: new Date(),
          programCode: target.programCode,
          rootWorkId: target.rootWorkId,
          deciderId: input.deciderEmployeeId,
          decisionType: 'Reverse',
          status: 'Approved',
          visibility: input.visibility ?? target.visibility,
          reversesDecisionId: target.id,
          decisionText: input.decisionText
        },
        include: { rootWork: true, decider: true, reversesDecision: true }
      });

      const dataset = await this.loadRippleDatasetTx(tx, input.companyId);
      if (dataset) {
        await this.persistNotificationsForDecisionTx(
          tx,
          input.companyId,
          dataset,
          reversal.id,
          reversal.decisionCode
        );
      }

      return this.mapDecisionRow(reversal);
    });
  }

  async listNotificationsForEmployee(
    companyId: string,
    employeeId: string
  ): Promise<ImpactNotificationEntity[]> {
    const rows = await this.prisma.impactNotification.findMany({
      where: { companyId, recipientEmployeeId: employeeId },
      include: {
        decision: { include: { decider: true } },
        recipientEmployee: true,
        affectedItems: { include: { workItem: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    return rows.map((n) => ({
      id: n.id,
      companyId: n.companyId,
      decisionId: n.decisionId,
      decisionCode: n.decision.decisionCode,
      decisionType: n.decision.decisionType,
      decisionVisibility: n.decision.visibility,
      deciderCode: n.decision.decider.employeeCode,
      deciderTeam: n.decision.decider.team,
      recipientEmployeeId: n.recipientEmployeeId,
      recipientEmployeeCode: n.recipientEmployee.employeeCode,
      actionState: n.actionState,
      safeContextSummary: n.safeContextSummary,
      rawDecisionText: n.decision.decisionText,
      affectedWorkCodes: n.affectedItems.map((i) => i.workItem.workCode),
      createdAt: n.createdAt.toISOString()
    }));
  }
}

export class PrismaWorkspaceExtensionRepository implements WorkspaceExtensionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private toRoleSeatEntity(row: {
    id: string;
    companyId: string;
    seatCode: string;
    seatType: 'HR' | 'TEAM_LEAD' | 'ROLE_MEMBER';
    roleLabel: string | null;
    activeUserId: string | null;
    activeEmployeeId: string | null;
    hrTeamAssignments: Array<{ team: string }>;
  }): RoleSeatEntity {
    return {
      id: row.id,
      companyId: row.companyId,
      seatCode: row.seatCode,
      seatType: row.seatType,
      roleLabel: row.roleLabel,
      activeUserId: row.activeUserId,
      activeEmployeeId: row.activeEmployeeId,
      assignedTeams: row.hrTeamAssignments.map((a) => a.team).sort()
    };
  }

  private async assertUserInCompanyTx(
    tx: Prisma.TransactionClient | PrismaClient,
    companyId: string,
    userId: string
  ): Promise<{ isAdmin: boolean; linkedEmployeeId: string | null }> {
    const [company, user, employee] = await Promise.all([
      tx.company.findUnique({ where: { id: companyId } }),
      tx.user.findUnique({ where: { id: userId } }),
      tx.employee.findFirst({ where: { companyId, userId } })
    ]);
    if (!company) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
    }
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', `User ${userId} not found`);
    }
    const isAdmin = company.adminUserId === userId;
    if (!isAdmin && !employee) {
      throw new AppError(
        403,
        'FORBIDDEN_TENANT_ACCESS',
        'Target user is not an approved member of this company'
      );
    }
    return { isAdmin, linkedEmployeeId: employee?.id ?? null };
  }

  async listRoleSeats(companyId: string): Promise<RoleSeatEntity[]> {
    const rows = await this.prisma.roleSeat.findMany({
      where: { companyId },
      include: { hrTeamAssignments: true },
      orderBy: { seatCode: 'asc' }
    });
    return rows.map((r) => this.toRoleSeatEntity(r));
  }

  async createRoleSeat(input: {
    companyId: string;
    seatCode: string;
    seatType: 'HR' | 'TEAM_LEAD' | 'ROLE_MEMBER';
    roleLabel?: string | null;
    activeUserId: string | null;
    activeEmployeeId: string | null;
  }): Promise<RoleSeatEntity> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.roleSeat.findUnique({
        where: {
          companyId_seatCode: {
            companyId: input.companyId,
            seatCode: input.seatCode
          }
        }
      });
      if (existing) {
        throw new AppError(409, 'SEAT_CODE_EXISTS', `Role seat "${input.seatCode}" already exists`);
      }

      let resolvedUserId = input.activeUserId;
      let resolvedEmployeeId = input.activeEmployeeId;

      if (resolvedUserId) {
        const member = await this.assertUserInCompanyTx(tx, input.companyId, resolvedUserId);
        if (!resolvedEmployeeId) {
          resolvedEmployeeId = member.linkedEmployeeId;
        }
      }

      if (resolvedEmployeeId) {
        const emp = await tx.employee.findFirst({
          where: { id: resolvedEmployeeId, companyId: input.companyId }
        });
        if (!emp) {
          throw new AppError(
            404,
            'EMPLOYEE_NOT_FOUND',
            `Employee ${resolvedEmployeeId} not found in company ${input.companyId}`
          );
        }
        if (resolvedUserId && emp.userId && emp.userId !== resolvedUserId) {
          throw new AppError(
            409,
            'EMPLOYEE_USER_MISMATCH',
            'Active user does not match the linked employee record'
          );
        }
        if (!resolvedUserId && emp.userId) {
          resolvedUserId = emp.userId;
        }
      }

      const created = await tx.roleSeat.create({
        data: {
          companyId: input.companyId,
          seatCode: input.seatCode,
          seatType: input.seatType,
          roleLabel: input.roleLabel ?? null,
          activeUserId: resolvedUserId,
          activeEmployeeId: resolvedEmployeeId
        },
        include: { hrTeamAssignments: true }
      });

      return this.toRoleSeatEntity(created);
    });
  }

  async findRoleSeatsForUser(companyId: string, userId: string): Promise<RoleSeatEntity[]> {
    const rows = await this.prisma.roleSeat.findMany({
      where: { companyId, activeUserId: userId },
      include: { hrTeamAssignments: true },
      orderBy: { seatCode: 'asc' }
    });
    return rows.map((r) => this.toRoleSeatEntity(r));
  }

  async assignTeamsToSeat(
    companyId: string,
    seatId: string,
    teams: string[],
    assignedByUserId: string
  ): Promise<RoleSeatEntity> {
    return this.prisma.$transaction(async (tx) => {
      const seat = await tx.roleSeat.findFirst({
        where: { id: seatId, companyId }
      });
      if (!seat) {
        throw new AppError(404, 'ROLE_SEAT_NOT_FOUND', 'Role seat not found');
      }

      await this.assertUserInCompanyTx(tx, companyId, assignedByUserId);

      const uniqueTeams = [...new Set(teams.map((t) => t.trim()).filter(Boolean))];
      await tx.hrTeamAssignment.deleteMany({
        where: { companyId, roleSeatId: seat.id }
      });

      for (const team of uniqueTeams) {
        await tx.hrTeamAssignment.create({
          data: {
            companyId,
            roleSeatId: seat.id,
            team,
            assignedByUserId
          }
        });
      }

      const updated = await tx.roleSeat.findFirstOrThrow({
        where: { id: seat.id, companyId },
        include: { hrTeamAssignments: true }
      });
      return this.toRoleSeatEntity(updated);
    });
  }

  async handoffRoleSeat(
    companyId: string,
    seatId: string,
    successorUserId: string,
    successorEmployeeId: string | null
  ): Promise<RoleSeatEntity> {
    return this.prisma.$transaction(async (tx) => {
      const seat = await tx.roleSeat.findFirst({
        where: { id: seatId, companyId }
      });
      if (!seat) {
        throw new AppError(404, 'ROLE_SEAT_NOT_FOUND', 'Role seat not found');
      }

      const member = await this.assertUserInCompanyTx(tx, companyId, successorUserId);
      let resolvedEmployeeId = successorEmployeeId ?? member.linkedEmployeeId;

      if (resolvedEmployeeId) {
        const emp = await tx.employee.findFirst({
          where: { id: resolvedEmployeeId, companyId }
        });
        if (!emp) {
          throw new AppError(
            404,
            'EMPLOYEE_NOT_FOUND',
            `Employee ${resolvedEmployeeId} not found in company ${companyId}`
          );
        }
        if (emp.userId && emp.userId !== successorUserId) {
          throw new AppError(
            409,
            'EMPLOYEE_USER_MISMATCH',
            'Successor user does not match the specified employee record'
          );
        }
      }

      // Update only seat holder linkage; never alter decisions.deciderId or employee.clearance.
      const updated = await tx.roleSeat.update({
        where: { id: seat.id },
        data: {
          activeUserId: successorUserId,
          activeEmployeeId: resolvedEmployeeId
        },
        include: { hrTeamAssignments: true }
      });

      return this.toRoleSeatEntity(updated);
    });
  }

  async listWorkExecutionProgress(companyId: string): Promise<WorkExecutionProgressEntity[]> {
    const rows = await this.prisma.workExecutionProgress.findMany({
      where: { companyId },
      include: { workItem: true, updatedByEmployee: true },
      orderBy: { updatedAt: 'desc' }
    });

    return rows.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      workItemId: row.workItemId,
      workCode: row.workItem.workCode,
      team: row.workItem.team,
      lastDecisionId: row.lastDecisionId,
      progressState: row.progressState,
      progressPercent: row.progressPercent,
      note: row.note,
      updatedByEmployeeId: row.updatedByEmployeeId ?? '',
      updatedByEmployeeCode: row.updatedByEmployee?.employeeCode ?? '',
      updatedAt: row.updatedAt.toISOString()
    }));
  }

  async upsertWorkExecutionProgress(input: {
    companyId: string;
    workCodeOrId: string;
    progressState: 'Not_Started' | 'In_Progress' | 'Blocked' | 'Completed';
    progressPercent: number;
    note: string | null;
    lastDecisionId: string | null;
    updatedByEmployeeId: string;
  }): Promise<WorkExecutionProgressEntity> {
    return this.prisma.$transaction(async (tx) => {
      const workItem = await tx.workItem.findFirst({
        where: {
          companyId: input.companyId,
          OR: [{ id: input.workCodeOrId }, { workCode: input.workCodeOrId }]
        }
      });
      if (!workItem) {
        throw new AppError(404, 'WORK_ITEM_NOT_FOUND', `Work item ${input.workCodeOrId} not found`);
      }

      const actor = await tx.employee.findFirst({
        where: { id: input.updatedByEmployeeId, companyId: input.companyId }
      });
      if (!actor) {
        throw new AppError(
          403,
          'EMPLOYEE_RECORD_REQUIRED',
          'Updating employee record does not belong to this company'
        );
      }

      let resolvedDecisionId: string | null = null;
      if (input.lastDecisionId) {
        const decision = await tx.decision.findFirst({
          where: {
            companyId: input.companyId,
            OR: [{ id: input.lastDecisionId }, { decisionCode: input.lastDecisionId }]
          }
        });
        if (!decision) {
          throw new AppError(
            404,
            'DECISION_NOT_FOUND',
            `Decision ${input.lastDecisionId} not found in company ${input.companyId}`
          );
        }
        resolvedDecisionId = decision.id;
      }

      const saved = await tx.workExecutionProgress.upsert({
        where: { workItemId: workItem.id },
        create: {
          companyId: input.companyId,
          workItemId: workItem.id,
          lastDecisionId: resolvedDecisionId,
          progressState: input.progressState,
          progressPercent: input.progressPercent,
          note: input.note,
          updatedByEmployeeId: actor.id
        },
        update: {
          lastDecisionId: resolvedDecisionId,
          progressState: input.progressState,
          progressPercent: input.progressPercent,
          note: input.note,
          updatedByEmployeeId: actor.id
        },
        include: { workItem: true, updatedByEmployee: true }
      });

      return {
        id: saved.id,
        companyId: saved.companyId,
        workItemId: saved.workItemId,
        workCode: saved.workItem.workCode,
        team: saved.workItem.team,
        lastDecisionId: saved.lastDecisionId,
        progressState: saved.progressState,
        progressPercent: saved.progressPercent,
        note: saved.note,
        updatedByEmployeeId: saved.updatedByEmployeeId ?? actor.id,
        updatedByEmployeeCode: saved.updatedByEmployee?.employeeCode ?? actor.employeeCode,
        updatedAt: saved.updatedAt.toISOString()
      };
    });
  }
}

/**
 * Legacy fail-loud stub retained only for unit tests that explicitly verify missing-schema handling.
 * Production server wiring in `index.ts` now uses `PrismaWorkspaceExtensionRepository`.
 */
export class PrismaPendingExtensionRepository implements WorkspaceExtensionRepository {
  private pendingError(feature: string): never {
    throw new AppError(
      501,
      'SCHEMA_DEPENDENCY_PENDING',
      `${feature} requires database migration adding role_seats, hr_team_assignments, and work_execution_progress to server/prisma/schema.prisma`
    );
  }

  async listRoleSeats(): Promise<RoleSeatEntity[]> {
    return this.pendingError('Role seats');
  }
  async createRoleSeat(): Promise<RoleSeatEntity> {
    return this.pendingError('Role seats');
  }
  async findRoleSeatsForUser(): Promise<RoleSeatEntity[]> {
    return [];
  }
  async assignTeamsToSeat(): Promise<RoleSeatEntity> {
    return this.pendingError('HR team assignments');
  }
  async handoffRoleSeat(): Promise<RoleSeatEntity> {
    return this.pendingError('Role seat handoff');
  }
  async listWorkExecutionProgress(): Promise<WorkExecutionProgressEntity[]> {
    return this.pendingError('Team execution progress');
  }
  async upsertWorkExecutionProgress(): Promise<WorkExecutionProgressEntity> {
    return this.pendingError('Team execution progress');
  }
}

export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async recordAuditLog(input: {
    companyId: string;
    actorUserId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  }): Promise<AuditLogEntity> {
    const row = await this.prisma.auditLog.create({
      data: {
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        summary: input.summary
      }
    });
    return {
      id: row.id,
      companyId: row.companyId,
      actorUserId: row.actorUserId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      summary: row.summary,
      createdAt: row.createdAt.toISOString()
    };
  }

  async listAuditLogs(companyId: string, limit = 50): Promise<AuditLogEntity[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: limit
    });
    return rows.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      actorUserId: row.actorUserId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      summary: row.summary,
      createdAt: row.createdAt.toISOString()
    }));
  }
}

export class PrismaPendingAuditLogRepository implements AuditLogRepository {
  async recordAuditLog(): Promise<AuditLogEntity> {
    throw new AppError(
      501,
      'SCHEMA_DEPENDENCY_PENDING',
      'Audit logs require an audit_logs table in server/prisma/schema.prisma'
    );
  }
  async listAuditLogs(): Promise<AuditLogEntity[]> {
    throw new AppError(
      501,
      'SCHEMA_DEPENDENCY_PENDING',
      'Audit logs require an audit_logs table in server/prisma/schema.prisma'
    );
  }
}
