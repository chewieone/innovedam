import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import type {
  AuditLogRepository,
  AuthRepository,
  CompanyRepository,
  OnboardingRepository,
  WorkbookRepository,
  WorkspaceExtensionRepository
} from './repositories/ports.js';
import {
  authRepoToStore,
  createAuthRouter,
  createInMemoryAuthStore,
  type AuthStore
} from './routes/authRouter.js';
import { createCompaniesRouter } from './routes/companiesRouter.js';
import { createDecisionsRouter, type DatasetProvider } from './routes/decisionsRouter.js';
import { createHealthRouter, type DatabaseHealthProbe } from './routes/healthRouter.js';
import { createHrRouter } from './routes/hrRouter.js';
import { createOnboardingRouter } from './routes/onboardingRouter.js';
import { createWorkspaceRouter } from './routes/workspaceRouter.js';

export interface AppDependencies {
  probeDb?: DatabaseHealthProbe;
  authStore?: AuthStore;
  authRepo?: AuthRepository;
  companyRepo?: CompanyRepository;
  onboardingRepo?: OnboardingRepository;
  workbookRepo?: WorkbookRepository;
  extensionRepo?: WorkspaceExtensionRepository;
  auditLogRepo?: AuditLogRepository;
  getDataset?: DatasetProvider;
  serveStaticClient?: boolean;
}

const defaultProbeDb: DatabaseHealthProbe = async () => {
  return env.databaseUrl ? 'connected' : 'unconfigured';
};

export function createApp(deps: AppDependencies = {}): express.Express {
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin,
      credentials: true
    })
  );

  // Allow binary/multipart .xlsx uploads on import-workbook before JSON parsing
  app.use(
    '/api/v1/companies/:companyId/import-workbook',
    express.raw({
      type: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/octet-stream',
        'multipart/form-data'
      ],
      limit: '10mb'
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  const apiRouter = express.Router();
  apiRouter.use(createHealthRouter(deps.probeDb ?? defaultProbeDb));

  const authStore =
    deps.authStore ??
    (deps.authRepo ? authRepoToStore(deps.authRepo) : createInMemoryAuthStore());
  apiRouter.use(createAuthRouter(authStore, deps.authRepo, deps.extensionRepo));

  if (deps.companyRepo && deps.workbookRepo) {
    apiRouter.use(createCompaniesRouter(deps.companyRepo, deps.workbookRepo));
  }
  if (deps.companyRepo && deps.onboardingRepo) {
    apiRouter.use(createOnboardingRouter(deps.companyRepo, deps.onboardingRepo));
  }
  if (deps.companyRepo && deps.workbookRepo) {
    apiRouter.use(
      createWorkspaceRouter(
        deps.companyRepo,
        deps.workbookRepo,
        deps.extensionRepo,
        deps.auditLogRepo
      )
    );
  }
  if (deps.companyRepo && deps.workbookRepo && deps.extensionRepo) {
    apiRouter.use(createHrRouter(deps.companyRepo, deps.workbookRepo, deps.extensionRepo));
  }

  const datasetProvider: DatasetProvider =
    deps.getDataset ??
    (deps.workbookRepo
      ? (companyId) => deps.workbookRepo!.getRippleDataset(companyId)
      : async () => null);
  apiRouter.use(createDecisionsRouter(datasetProvider, deps.companyRepo, deps.workbookRepo));

  app.use('/api/v1', apiRouter);

  if (deps.serveStaticClient) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const clientDist = path.resolve(__dirname, '../../client/dist');
    if (fs.existsSync(clientDist)) {
      app.use(express.static(clientDist));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(clientDist, 'index.html'));
      });
    }
  }

  app.use(errorHandler);
  return app;
}
