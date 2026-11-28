import { PrismaClient } from '@prisma/client';
import { createApp } from './app.js';
import { env } from './config/env.js';
import {
  PrismaAuthRepository,
  PrismaCompanyRepository,
  PrismaOnboardingRepository,
  PrismaPendingAuditLogRepository,
  PrismaPendingExtensionRepository,
  PrismaWorkbookRepository
} from './repositories/prismaRepositories.js';

const prisma = env.databaseUrl ? new PrismaClient() : null;

const app = createApp({
  serveStaticClient: env.nodeEnv === 'production',
  ...(prisma
    ? {
        authRepo: new PrismaAuthRepository(prisma),
        companyRepo: new PrismaCompanyRepository(prisma),
        onboardingRepo: new PrismaOnboardingRepository(prisma),
        workbookRepo: new PrismaWorkbookRepository(prisma),
        extensionRepo: new PrismaPendingExtensionRepository(),
        auditLogRepo: new PrismaPendingAuditLogRepository()
      }
    : {}),
  probeDb: async () => {
    if (!prisma) return 'unconfigured';
    try {
      await prisma.$queryRaw`SELECT 1`;
      return 'connected';
    } catch {
      return 'disconnected';
    }
  }
});

app.listen(env.port, () => {
  console.log(`Server listening on http://localhost:${env.port}`);
});
