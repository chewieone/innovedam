import { Router } from 'express';
import type { Clearance } from '@innovedam/shared';
import { requireAuth } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorHandler.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type {
  AuditLogRepository,
  CompanyRepository,
  WorkbookRepository,
  WorkspaceExtensionRepository
} from '../repositories/ports.js';
import { UpdateWorkProgressSchema } from '../schemas/backendSchemas.js';
import {
  assertCanUpdateTeamProgress,
  projectDecisionForViewer
} from '../services/hrWorkspaceService.js';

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

  router.get(
    '/companies/:companyId/work-items',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const { workItems, dependencies } = await workbookRepo.listWorkItems(companyId);

        const teamFilter = req.query.team ? String(req.query.team).toLowerCase() : null;
        const statusFilter = req.query.status ? String(req.query.status) : null;
        const programFilter = req.query.programCode ? String(req.query.programCode) : null;

        const filtered = workItems.filter((item) => {
          if (teamFilter && item.team.toLowerCase() !== teamFilter) return false;
          if (statusFilter && item.status !== statusFilter) return false;
          if (programFilter && item.programCode !== programFilter) return false;
          return true;
        });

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
        const employee = req.companyMembership?.employee;
        if (!employee) {
          res.status(200).json({ items: [] });
          return;
        }

        const raw = await workbookRepo.listNotificationsForEmployee(companyId, employee.id);
        const viewerClearance: Clearance = employee.clearance;

        const items = raw.map((n) => {
          const isRedacted =
            viewerClearance === 'Internal' && n.decisionVisibility === 'Confidential';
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

        const [employees, workData, decisions, notifications] = await Promise.all([
          workbookRepo.listEmployees(companyId),
          workbookRepo.listWorkItems(companyId),
          workbookRepo.listDecisions(companyId),
          employee
            ? workbookRepo.listNotificationsForEmployee(companyId, employee.id)
            : Promise.resolve([])
        ]);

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
          ? workData.workItems.filter(
              (w) => w.ownerId === employee.id || w.team === employee.team
            )
          : [];

        const seats = extensionRepo
          ? await extensionRepo.findRoleSeatsForUser(companyId, req.authUser!.userId)
          : [];
        const assignedHrTeams = [
          ...new Set(
            seats.filter((s) => s.seatType === 'HR').flatMap((s) => s.assignedTeams)
          )
        ].sort();

        res.status(200).json({
          company: membership.company,
          isAdmin: membership.isAdmin,
          employee,
          assignedHrTeams,
          myTeam: {
            manager,
            members: myTeamMembers,
            directReports
          },
          myWork: myWorkItems,
          myNotifications: notifications.map((n) => {
            const isRedacted =
              viewerClearance === 'Internal' && n.decisionVisibility === 'Confidential';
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
            .map((d) => projectDecisionForViewer(d, viewerClearance))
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

        const actor = assertCanUpdateTeamProgress(req.companyMembership!, targetItem.team);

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
