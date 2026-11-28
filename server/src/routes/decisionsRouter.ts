import { Router } from 'express';
import type { Clearance } from '@innovedam/shared';
import { AppError } from '../middleware/errorHandler.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type { CompanyRepository, WorkbookRepository } from '../repositories/ports.js';
import { CreateDecisionSchema, ReverseDecisionSchema } from '../schemas/backendSchemas.js';
import { projectDecisionForViewer } from '../services/hrWorkspaceService.js';
import {
  computeDecisionRipple,
  type RippleDataset
} from '../services/rippleEngine.js';

export type DatasetProvider = (companyId: string) => Promise<RippleDataset | null>;

export function createDecisionsRouter(
  getDataset: DatasetProvider,
  companyRepo?: CompanyRepository,
  workbookRepo?: WorkbookRepository
): Router {
  const router = Router();
  const tenant = companyRepo ? createTenantMiddleware(companyRepo) : null;

  const memberGuard = tenant ? [requireAuth, tenant.requireApprovedMember] : [requireAuth];

  router.get('/companies/:companyId/decisions', ...memberGuard, async (req, res, next) => {
    try {
      if (!workbookRepo) {
        throw new AppError(501, 'NOT_CONFIGURED', 'Workbook repository is not configured');
      }
      const companyId = String(req.params.companyId);
      const viewerClearance: Clearance =
        req.companyMembership?.employee?.clearance ?? req.authUser?.clearance ?? 'Internal';
      const isAdmin = req.companyMembership?.isAdmin ?? false;

      const decisions = await workbookRepo.listDecisions(companyId);
      const projected = decisions.map((d) => projectDecisionForViewer(d, viewerClearance, isAdmin));
      res.status(200).json({ items: projected });
    } catch (err) {
      next(err);
    }
  });

  router.post('/companies/:companyId/decisions', ...memberGuard, async (req, res, next) => {
    try {
      if (!workbookRepo) {
        throw new AppError(501, 'NOT_CONFIGURED', 'Workbook repository is not configured');
      }
      const companyId = String(req.params.companyId);
      const decider = req.companyMembership?.employee;
      if (!decider) {
        throw new AppError(
          403,
          'EMPLOYEE_RECORD_REQUIRED',
          'An approved employee record is required to author decisions'
        );
      }

      const parsed = CreateDecisionSchema.parse(req.body);
      const created = await workbookRepo.createDraftDecision({
        companyId,
        decisionCode: parsed.decisionCode,
        programCode: parsed.programCode,
        rootWorkCode: parsed.rootWorkId,
        deciderEmployeeId: decider.id,
        decisionType: parsed.decisionType,
        visibility: parsed.visibility,
        decisionText: parsed.decisionText
      });

      res.status(201).json(
        projectDecisionForViewer(
          created,
          decider.clearance,
          req.companyMembership?.isAdmin ?? false
        )
      );
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/companies/:companyId/decisions/:decisionId/approve',
    ...memberGuard,
    async (req, res, next) => {
      try {
        if (!workbookRepo || !tenant) {
          throw new AppError(501, 'NOT_CONFIGURED', 'Workbook repository is not configured');
        }
        const m = req.companyMembership!;
        if (!m.isAdmin && m.employee?.role.toLowerCase() !== 'manager') {
          throw new AppError(
            403,
            'MANAGER_OR_ADMIN_REQUIRED',
            'Only a Manager or Company Admin may approve decisions'
          );
        }

        const companyId = String(req.params.companyId);
        const decisionKey = String(req.params.decisionId);
        const approved = await workbookRepo.approveDecision(companyId, decisionKey);
        const viewerClearance: Clearance = m.employee?.clearance ?? 'Internal';
        res.status(200).json(projectDecisionForViewer(approved, viewerClearance, m.isAdmin));
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/companies/:companyId/decisions/:decisionId/reverse',
    ...memberGuard,
    async (req, res, next) => {
      try {
        if (!workbookRepo) {
          throw new AppError(501, 'NOT_CONFIGURED', 'Workbook repository is not configured');
        }
        const m = req.companyMembership!;
        if (!m.employee) {
          throw new AppError(
            403,
            'EMPLOYEE_RECORD_REQUIRED',
            'An approved employee record is required to reverse decisions'
          );
        }
        if (!m.isAdmin && m.employee.role.toLowerCase() !== 'manager') {
          throw new AppError(
            403,
            'MANAGER_OR_ADMIN_REQUIRED',
            'Only a Manager or Company Admin may reverse decisions'
          );
        }

        const companyId = String(req.params.companyId);
        const targetDecisionKey = String(req.params.decisionId);
        const parsed = ReverseDecisionSchema.parse(req.body);

        const reversal = await workbookRepo.createAndApproveReversal({
          companyId,
          targetDecisionKey,
          deciderEmployeeId: m.employee.id,
          decisionCode: parsed.decisionCode,
          decisionText: parsed.decisionText,
          visibility: parsed.visibility
        });

        res.status(201).json(projectDecisionForViewer(reversal, m.employee.clearance, m.isAdmin));
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/decisions/:decisionId/ripple',
    ...memberGuard,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const decisionId = String(req.params.decisionId);
        const dataset = await getDataset(companyId);

        if (!dataset) {
          throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
        }

        const exists = dataset.decisions.some((d) => d.decisionId === decisionId);
        if (!exists) {
          throw new AppError(404, 'DECISION_NOT_FOUND', `Decision ${decisionId} not found`);
        }

        const viewerClearance: Clearance =
          req.companyMembership?.employee?.clearance ?? req.authUser?.clearance ?? 'Internal';
        const ripple = computeDecisionRipple(dataset, decisionId, viewerClearance, {
          isAdmin: req.companyMembership?.isAdmin ?? false
        });
        res.status(200).json(ripple);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/decisions/:decisionId/export',
    ...memberGuard,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const decisionId = String(req.params.decisionId);
        const format = String(req.query.format ?? 'json').toLowerCase();

        if (format !== 'json' && format !== 'csv') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Export format must be "json" or "csv"');
        }

        const dataset = await getDataset(companyId);
        if (!dataset) {
          throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
        }
        const exists = dataset.decisions.some((d) => d.decisionId === decisionId);
        if (!exists) {
          throw new AppError(404, 'DECISION_NOT_FOUND', `Decision ${decisionId} not found`);
        }

        const viewerClearance: Clearance =
          req.companyMembership?.employee?.clearance ?? req.authUser?.clearance ?? 'Internal';
        const ripple = computeDecisionRipple(dataset, decisionId, viewerClearance, {
          isAdmin: req.companyMembership?.isAdmin ?? false
        });

        if (format === 'json') {
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="ripple-${decisionId}.json"`
          );
          res.status(200).json(ripple);
          return;
        }

        const escapeCsv = (val: string | number | boolean | null): string => {
          const str = val === null ? '' : String(val);
          const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
          return `"${safe.replace(/"/g, '""')}"`;
        };

        const header = [
          'decision_id',
          'decision_status',
          'decision_visibility',
          'is_redacted',
          'action_state',
          'work_id',
          'program_id',
          'deliverable',
          'team',
          'owner_id',
          'work_status',
          'hop_depth',
          'notifies_owner',
          'safe_context'
        ].join(',');

        const rows = ripple.affectedNodes.map((node) =>
          [
            ripple.decision.decisionId,
            ripple.decision.status,
            ripple.decision.visibility,
            ripple.decision.isRedacted,
            ripple.actionState,
            node.workId,
            node.programId,
            node.deliverable,
            node.team,
            node.ownerId,
            node.status,
            node.hopDepth,
            node.notifiesOwner,
            ripple.decision.safeActionContext
          ]
            .map(escapeCsv)
            .join(',')
        );

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="ripple-${decisionId}.csv"`
        );
        res.status(200).send([header, ...rows].join('\n'));
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
