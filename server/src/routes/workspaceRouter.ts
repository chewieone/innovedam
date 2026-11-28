import { Router } from 'express';
import type { Clearance } from '@innovedam/shared';
import { requireAuth } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorHandler.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type {
  AuditLogRepository,
  CompanyRepository,
  WorkbookRepository,
  WorkExecutionProgressEntity,
  WorkItemEntity,
  WorkspaceExtensionRepository
} from '../repositories/ports.js';
import {
  CreateEmployeeSchema,
  UpdateEmployeeSchema,
  UpdateWorkProgressSchema
} from '../schemas/backendSchemas.js';
import {
  assertCanUpdateTeamProgress,
  projectDecisionForViewer
} from '../services/hrWorkspaceService.js';
import { redactWorkItemForViewer } from '../services/redactionService.js';

function projectWorkItemForViewer(
  item: WorkItemEntity,
  viewerClearance: Clearance,
  isAdmin: boolean,
  progressByWorkCode: Map<string, WorkExecutionProgressEntity>
) {
  const masked = redactWorkItemForViewer(
    {
      deliverable: item.deliverable,
      dueDate: item.dueDate,
      visibility: item.visibility
    },
    viewerClearance,
    isAdmin
  );

  return {
    id: item.id,
    companyId: item.companyId,
    workCode: item.workCode,
    programCode: item.programCode,
    deliverable: masked.deliverable,
    ownerId: item.ownerId,
    ownerCode: item.ownerCode,
    team: item.team,
    status: item.status,
    dueDate: masked.dueDate ?? null,
    visibility: item.visibility,
    isRedacted: masked.isRedacted,
    executionProgress: progressByWorkCode.get(item.workCode) ?? null
  };
}

export function createWorkspaceRouter(
  companyRepo: CompanyRepository,
  workbookRepo: WorkbookRepository,
  extensionRepo?: WorkspaceExtensionRepository,
  auditLogRepo?: AuditLogRepository
): Router {
  const router = Router();
  const tenant = createTenantMiddleware(companyRepo);

  router.get(
    '/companies/:companyId/employees',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const employees = await workbookRepo.listEmployees(companyId);
        res.status(200).json({ items: employees });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/companies/:companyId/employees',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const parsed = CreateEmployeeSchema.parse(req.body);
        const created = await workbookRepo.createEmployee({
          companyId,
          employeeCode: parsed.employeeCode,
          team: parsed.team,
          role: parsed.role,
          managerId: parsed.managerId ?? null,
          clearance: parsed.clearance
        });
        if (auditLogRepo) {
          await auditLogRepo.recordAuditLog({
            companyId,
            actorUserId: req.authUser!.userId,
            action: 'EMPLOYEE_CREATED',
            targetType: 'Employee',
            targetId: created.employeeCode,
            summary: `Created ${created.employeeCode} (${created.team} · ${created.role})`
          });
        }
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/companies/:companyId/employees/:employeeId',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const employeeKey = String(req.params.employeeId);
        const parsed = UpdateEmployeeSchema.parse(req.body);
        const updated = await workbookRepo.updateEmployee({
          companyId,
          employeeKey,
          team: parsed.team,
          role: parsed.role,
          managerId: parsed.managerId,
          clearance: parsed.clearance
        });
        if (auditLogRepo) {
          await auditLogRepo.recordAuditLog({
            companyId,
            actorUserId: req.authUser!.userId,
            action: 'EMPLOYEE_UPDATED',
            targetType: 'Employee',
            targetId: updated.employeeCode,
            summary: `Updated ${updated.employeeCode} (${updated.team} · ${updated.role})`
          });
        }
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/work-items',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const membership = req.companyMembership!;
        const viewerClearance: Clearance = membership.employee?.clearance ?? 'Internal';

        const [{ workItems, dependencies }, progressRows] = await Promise.all([
          workbookRepo.listWorkItems(companyId),
          extensionRepo ? extensionRepo.listWorkExecutionProgress(companyId) : Promise.resolve([])
        ]);

        const progressByWorkCode = new Map(progressRows.map((p) => [p.workCode, p]));

        const teamFilter = req.query.team ? String(req.query.team).toLowerCase() : null;
        const statusFilter = req.query.status ? String(req.query.status) : null;
        const programFilter = req.query.programCode ? String(req.query.programCode) : null;

        const filtered = workItems
          .filter((item) => {
            if (teamFilter && item.team.toLowerCase() !== teamFilter) return false;
            if (statusFilter && item.status !== statusFilter) return false;
            if (programFilter && item.programCode !== programFilter) return false;
            return true;
          })
          .map((item) =>
            projectWorkItemForViewer(
              item,
              viewerClearance,
              membership.isAdmin,
              progressByWorkCode
            )
          );

        res.status(200).json({ items: filtered, dependencies });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/notifications',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const membership = req.companyMembership!;
        const employee = membership.employee;
        if (!employee) {
          res.status(200).json({ items: [] });
          return;
        }

        const raw = await workbookRepo.listNotificationsForEmployee(companyId, employee.id);
        const viewerClearance: Clearance = employee.clearance;

        const items = raw.map((n) => {
          const isRedacted =
            !membership.isAdmin &&
            viewerClearance === 'Internal' &&
            n.decisionVisibility === 'Confidential';
          return {
            id: n.id,
            decisionCode: n.decisionCode,
            decisionType: n.decisionType,
            decisionVisibility: n.decisionVisibility,
            originalAuthorCode: n.deciderCode,
            originalAuthorTeam: n.deciderTeam,
            actionState: n.actionState,
            affectedWorkCodes: n.affectedWorkCodes,
            isRedacted,
            decisionText: isRedacted ? null : n.rawDecisionText,
            safeActionContext: isRedacted ? n.safeContextSummary : n.rawDecisionText,
            createdAt: n.createdAt
          };
        });

        res.status(200).json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/my-workspace',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const membership = req.companyMembership!;
        const employee = membership.employee;
        const viewerClearance: Clearance = employee?.clearance ?? 'Internal';

        const [employees, workData, decisions, notifications, seats, progressRows] =
          await Promise.all([
            workbookRepo.listEmployees(companyId),
            workbookRepo.listWorkItems(companyId),
            workbookRepo.listDecisions(companyId),
            employee
              ? workbookRepo.listNotificationsForEmployee(companyId, employee.id)
              : Promise.resolve([]),
            extensionRepo
              ? extensionRepo.findRoleSeatsForUser(companyId, req.authUser!.userId)
              : Promise.resolve([]),
            extensionRepo
              ? extensionRepo.listWorkExecutionProgress(companyId)
              : Promise.resolve([])
          ]);

        const progressByWorkCode = new Map(progressRows.map((p) => [p.workCode, p]));

        const myTeamMembers = employee
          ? employees.filter((e) => e.team === employee.team)
          : [];
        const manager = employee?.managerId
          ? (employees.find((e) => e.id === employee.managerId) ?? null)
          : null;
        const directReports = employee
          ? employees.filter((e) => e.managerId === employee.id)
          : [];

        const myWorkItems = employee
          ? workData.workItems
              .filter((w) => w.ownerId === employee.id || w.team === employee.team)
              .map((w) =>
                projectWorkItemForViewer(
                  w,
                  viewerClearance,
                  membership.isAdmin,
                  progressByWorkCode
                )
              )
          : [];

        const assignedTeams = [
          ...new Set(seats.flatMap((s) => s.assignedTeams))
        ].sort();

        res.status(200).json({
          company: membership.company,
          isAdmin: membership.isAdmin,
          employee,
          roleSeats: seats,
          assignedTeams,
          // Compatibility alias retained for existing clients
          assignedHrTeams: assignedTeams,
          myTeam: {
            manager,
            members: myTeamMembers,
            directReports
          },
          myWork: myWorkItems,
          myNotifications: notifications.map((n) => {
            const isRedacted =
              !membership.isAdmin &&
              viewerClearance === 'Internal' &&
              n.decisionVisibility === 'Confidential';
            return {
              id: n.id,
              decisionCode: n.decisionCode,
              decisionType: n.decisionType,
              actionState: n.actionState,
              affectedWorkCodes: n.affectedWorkCodes,
              isRedacted,
              decisionText: isRedacted ? null : n.rawDecisionText,
              safeActionContext: isRedacted ? n.safeContextSummary : n.rawDecisionText
            };
          }),
          recentDecisions: decisions
            .slice(0, 20)
            .map((d) => projectDecisionForViewer(d, viewerClearance, membership.isAdmin))
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/companies/:companyId/work-items/:workId/progress',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        if (!extensionRepo) {
          throw new AppError(
            501,
            'SCHEMA_DEPENDENCY_PENDING',
            'work_execution_progress table is not yet present in server/prisma/schema.prisma'
          );
        }

        const companyId = String(req.params.companyId);
        const workId = String(req.params.workId);
        const parsed = UpdateWorkProgressSchema.parse(req.body);

        const { workItems } = await workbookRepo.listWorkItems(companyId);
        const targetItem = workItems.find(
          (w) => w.id === workId || w.workCode === workId
        );
        if (!targetItem) {
          throw new AppError(404, 'WORK_ITEM_NOT_FOUND', `Work item ${workId} not found`);
        }

        const userRoleSeats = await extensionRepo.findRoleSeatsForUser(
          companyId,
          req.authUser!.userId
        );
        const actor = assertCanUpdateTeamProgress(
          req.companyMembership!,
          targetItem.team,
          userRoleSeats
        );

        const defaultPercent =
          parsed.progressPercent ??
          (parsed.progressState === 'Completed'
            ? 100
            : parsed.progressState === 'In_Progress'
              ? 50
              : 0);

        const updated = await extensionRepo.upsertWorkExecutionProgress({
          companyId,
          workCodeOrId: targetItem.workCode,
          progressState: parsed.progressState,
          progressPercent: defaultPercent,
          note: parsed.note ?? null,
          lastDecisionId: parsed.decisionId ?? null,
          updatedByEmployeeId: actor.id
        });

        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/audit-logs',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireManagerOrAdmin,
    async (req, res, next) => {
      try {
        if (!auditLogRepo) {
          throw new AppError(
            501,
            'SCHEMA_DEPENDENCY_PENDING',
            'Audit logs require an audit_logs table in server/prisma/schema.prisma'
          );
        }
        const companyId = String(req.params.companyId);
        const limitRaw = req.query.limit ? Number(req.query.limit) : 50;
        const limit = Number.isInteger(limitRaw) && limitRaw > 0 && limitRaw <= 200 ? limitRaw : 50;
        const items = await auditLogRepo.listAuditLogs(companyId, limit);
        res.status(200).json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
