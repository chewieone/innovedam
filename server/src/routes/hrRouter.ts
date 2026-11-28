import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type {
  CompanyRepository,
  WorkbookRepository,
  WorkspaceExtensionRepository
} from '../repositories/ports.js';
import {
  AssignSeatTeamsSchema,
  CreateRoleSeatSchema,
  HandoffRoleSeatSchema
} from '../schemas/backendSchemas.js';
import { getAssignedTeamsTracking } from '../services/hrWorkspaceService.js';

export function createHrRouter(
  companyRepo: CompanyRepository,
  workbookRepo: WorkbookRepository,
  extensionRepo: WorkspaceExtensionRepository
): Router {
  const router = Router();
  const tenant = createTenantMiddleware(companyRepo);

  router.get(
    '/companies/:companyId/role-seats',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const seats = await extensionRepo.listRoleSeats(companyId);
        res.status(200).json({ items: seats });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/companies/:companyId/role-seats',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const parsed = CreateRoleSeatSchema.parse(req.body);
        const created = await extensionRepo.createRoleSeat({
          companyId,
          seatCode: parsed.seatCode,
          seatType: parsed.seatType,
          roleLabel: parsed.roleLabel ?? null,
          activeUserId: parsed.activeUserId ?? null,
          activeEmployeeId: parsed.activeEmployeeId ?? null
        });
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/companies/:companyId/role-seats/:seatId/teams',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const seatId = String(req.params.seatId);
        const parsed = AssignSeatTeamsSchema.parse(req.body);
        const updated = await extensionRepo.assignTeamsToSeat(
          companyId,
          seatId,
          parsed.teams,
          req.authUser!.userId
        );
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/companies/:companyId/role-seats/:seatId/handoff',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const seatId = String(req.params.seatId);
        const parsed = HandoffRoleSeatSchema.parse(req.body);
        const updated = await extensionRepo.handoffRoleSeat(
          companyId,
          seatId,
          parsed.successorUserId,
          parsed.successorEmployeeId ?? null
        );
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/companies/:companyId/assigned-teams-tracking',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const requestedTeam = req.query.team ? String(req.query.team) : undefined;
        const tracking = await getAssignedTeamsTracking({
          companyId,
          userId: req.authUser!.userId,
          membership: req.companyMembership!,
          requestedTeam,
          legacyHrErrorCodes: false,
          workbookRepo,
          extensionRepo
        });
        res.status(200).json(tracking);
      } catch (err) {
        next(err);
      }
    }
  );

  // Compatibility alias retained for existing clients
  router.get(
    '/companies/:companyId/hr/assigned-teams-tracking',
    requireAuth,
    tenant.requireApprovedMember,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const requestedTeam = req.query.team ? String(req.query.team) : undefined;
        const tracking = await getAssignedTeamsTracking({
          companyId,
          userId: req.authUser!.userId,
          membership: req.companyMembership!,
          requestedTeam,
          legacyHrErrorCodes: true,
          workbookRepo,
          extensionRepo
        });
        res.status(200).json(tracking);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
