import { Router } from 'express';
import { OnboardingStatusSchema } from '@innovedam/shared';
import { requireAuth } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorHandler.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type { CompanyRepository, OnboardingRepository } from '../repositories/ports.js';
import {
  CreateOnboardingRequestSchema,
  ReviewOnboardingRequestSchema
} from '../schemas/backendSchemas.js';

export function createOnboardingRouter(
  companyRepo: CompanyRepository,
  onboardingRepo: OnboardingRepository
): Router {
  const router = Router();
  const tenant = createTenantMiddleware(companyRepo);

  router.post('/companies/:companyId/onboarding-requests', requireAuth, async (req, res, next) => {
    try {
      const companyId = String(req.params.companyId);
      const company = await companyRepo.findCompanyById(companyId);
      if (!company) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
      }

      const parsed = CreateOnboardingRequestSchema.parse(req.body);
      const created = await onboardingRepo.createRequest({
        companyId,
        userId: req.authUser!.userId,
        requestedTeam: parsed.requestedTeam,
        requestedRole: parsed.requestedRole,
        targetManagerCode: parsed.targetManagerId,
        claimedEmployeeCode: parsed.claimedEmployeeCode
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/companies/:companyId/onboarding-requests',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireManagerOrAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const statusParam = req.query.status ? String(req.query.status) : undefined;
        const status = statusParam ? OnboardingStatusSchema.parse(statusParam) : undefined;

        const allRequests = await onboardingRepo.listRequests(companyId, status);
        const membership = req.companyMembership!;
        // Non-admin managers only see requests directed to them or their team
        const scopedRequests = membership.isAdmin
          ? allRequests
          : allRequests.filter(
              (r) =>
                r.targetManagerId === membership.employee?.id ||
                r.requestedTeam.toLowerCase() === membership.employee?.team.toLowerCase()
            );

        res.status(200).json({ items: scopedRequests });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/companies/:companyId/onboarding-requests/:requestId/review',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireManagerOrAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const requestId = String(req.params.requestId);
        const parsed = ReviewOnboardingRequestSchema.parse(req.body);

        const existing = await onboardingRepo.findRequestById(companyId, requestId);
        if (!existing) {
          throw new AppError(404, 'ONBOARDING_REQUEST_NOT_FOUND', 'Onboarding request not found');
        }

        const membership = req.companyMembership!;
        if (
          !membership.isAdmin &&
          existing.targetManagerId !== membership.employee?.id &&
          existing.requestedTeam.toLowerCase() !== membership.employee?.team.toLowerCase()
        ) {
          throw new AppError(
            403,
            'FORBIDDEN_ONBOARDING_SCOPE',
            'Managers can only review onboarding requests for their own team or direct reports'
          );
        }

        const result = await onboardingRepo.reviewRequest({
          companyId,
          requestId,
          reviewerUserId: req.authUser!.userId,
          decision: parsed.decision,
          clearance: parsed.clearance,
          linkEmployeeCode: parsed.linkEmployeeCode,
          assignedRole: parsed.assignedRole,
          assignedTeam: parsed.assignedTeam
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
