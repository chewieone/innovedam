import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorHandler.js';
import { createTenantMiddleware } from '../middleware/tenantMiddleware.js';
import type { CompanyRepository, WorkbookRepository } from '../repositories/ports.js';
import { CreateCompanySchema } from '../schemas/backendSchemas.js';
import {
  extractMultipartFileBuffer,
  parsePs02XlsxBuffer,
  validateWorkbookPayload
} from '../services/xlsxParserService.js';

export function createCompaniesRouter(
  companyRepo: CompanyRepository,
  workbookRepo: WorkbookRepository
): Router {
  const router = Router();
  const tenant = createTenantMiddleware(companyRepo);

  router.get('/companies', requireAuth, async (req, res, next) => {
    try {
      const scope = String(req.query.scope ?? 'all');
      const companies =
        scope === 'mine'
          ? await companyRepo.listCompaniesForUser(req.authUser!.userId)
          : await companyRepo.listCompanies();
      res.status(200).json({ items: companies });
    } catch (err) {
      next(err);
    }
  });

  router.post('/companies', requireAuth, async (req, res, next) => {
    try {
      const parsed = CreateCompanySchema.parse(req.body);
      const slug =
        parsed.slug ??
        parsed.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');

      const result = await companyRepo.createCompanyWithAdmin({
        name: parsed.name,
        slug,
        adminUserId: req.authUser!.userId,
        adminTeam: parsed.adminTeam ?? 'Leadership',
        adminClearance: parsed.adminClearance ?? 'Confidential'
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/companies/:companyId/import-workbook',
    requireAuth,
    tenant.requireApprovedMember,
    tenant.requireAdmin,
    async (req, res, next) => {
      try {
        const companyId = String(req.params.companyId);
        const contentType = req.headers['content-type'] ?? '';

        let payload;
        if (Buffer.isBuffer(req.body)) {
          if (contentType.includes('multipart/form-data')) {
            const fileBuffer = extractMultipartFileBuffer(req.body, contentType);
            if (!fileBuffer) {
              throw new AppError(400, 'MISSING_FILE', 'No .xlsx file part found in multipart upload');
            }
            payload = parsePs02XlsxBuffer(fileBuffer);
          } else {
            payload = parsePs02XlsxBuffer(req.body);
          }
        } else {
          payload = validateWorkbookPayload(req.body);
        }

        const summary = await workbookRepo.replaceCompanyDataset(companyId, payload);
        res.status(200).json({
          imported: true,
          companyId,
          summary
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
