import type { NextFunction, Request, Response } from 'express';
import type { CompanyRepository, MembershipContext } from '../repositories/ports.js';
import { AppError } from './errorHandler.js';

declare global {
  namespace Express {
    interface Request {
      companyMembership?: MembershipContext;
    }
  }
}

export function createTenantMiddleware(companyRepo: CompanyRepository) {
  async function requireApprovedMember(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.authUser?.userId;
      if (!userId) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
      }

      const companyId = String(req.params.companyId);
      const membership = await companyRepo.getMembershipContext(companyId, userId);

      if (!membership) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', `Company ${companyId} not found`);
      }

      if (!membership.isAdmin && !membership.employee) {
        if (membership.latestOnboardingRequest?.status === 'Pending') {
          throw new AppError(
            403,
            'ONBOARDING_PENDING',
            'Your onboarding request is awaiting manager approval'
          );
        }
        throw new AppError(
          403,
          'FORBIDDEN_TENANT_ACCESS',
          'You are not an approved member of this company'
        );
      }

      req.companyMembership = membership;
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
    if (!req.companyMembership?.isAdmin) {
      next(new AppError(403, 'ADMIN_REQUIRED', 'Company admin privileges required'));
      return;
    }
    next();
  }

  function requireManagerOrAdmin(req: Request, _res: Response, next: NextFunction): void {
    const m = req.companyMembership;
    if (!m) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    const isManager = m.employee?.role.toLowerCase() === 'manager';
    if (!m.isAdmin && !isManager) {
      next(
        new AppError(403, 'MANAGER_OR_ADMIN_REQUIRED', 'Manager or admin privileges required')
      );
      return;
    }
    next();
  }

  return {
    requireApprovedMember,
    requireAdmin,
    requireManagerOrAdmin
  };
}
