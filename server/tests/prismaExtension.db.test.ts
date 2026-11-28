import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import {
  PrismaAuthRepository,
  PrismaCompanyRepository,
  PrismaWorkbookRepository,
  PrismaWorkspaceExtensionRepository
} from '../src/repositories/prismaRepositories.js';

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabaseUrl)(
  'PrismaWorkspaceExtensionRepository (Live PostgreSQL)',
  () => {
    const prisma = new PrismaClient();
    const createdUserIds: string[] = [];
    const createdCompanyIds: string[] = [];

    afterAll(async () => {
      try {
        if (createdCompanyIds.length > 0) {
          await prisma.company.deleteMany({
            where: { id: { in: createdCompanyIds } }
          });
        }
        if (createdUserIds.length > 0) {
          await prisma.user.deleteMany({
            where: { id: { in: createdUserIds } }
          });
        }
      } finally {
        await prisma.$disconnect();
      }
    });

    it('persists role seats, assigned teams, successor handoff, and execution progress scoped to company', async () => {
      const suffix = `${Date.now()}`;
      const authRepo = new PrismaAuthRepository(prisma);
      const companyRepo = new PrismaCompanyRepository(prisma);
      const workbookRepo = new PrismaWorkbookRepository(prisma);
      const extRepo = new PrismaWorkspaceExtensionRepository(prisma);

      const admin = await authRepo.createUser({
        email: `dbtest-admin-${suffix}@example.test`,
        fullName: 'DB Test Admin',
        passwordHash: 'synthetic-hash'
      });
      createdUserIds.push(admin.id);

      const successor = await authRepo.createUser({
        email: `dbtest-succ-${suffix}@example.test`,
        fullName: 'DB Test Successor',
        passwordHash: 'synthetic-hash'
      });
      createdUserIds.push(successor.id);

      const { company, adminEmployee } = await companyRepo.createCompanyWithAdmin({
        name: `DB Test Co ${suffix}`,
        slug: `db-test-co-${suffix}`,
        adminUserId: admin.id,
        adminTeam: 'Operations',
        adminClearance: 'Internal'
      });
      createdCompanyIds.push(company.id);

      await workbookRepo.replaceCompanyDataset(company.id, {
        employees: [
          {
            employee_id: 'DB-E1',
            team: 'Operations',
            role: 'Manager',
            manager_id: '',
            clearance: 'Internal'
          }
        ],
        workItems: [
          {
            work_id: 'DB-W1',
            program_id: 'DB-P1',
            deliverable: 'Synthetic DB Deliverable',
            owner_id: 'DB-E1',
            team: 'Operations',
            status: 'Open',
            due_date: '2026-12-15',
            visibility: 'Internal'
          }
        ],
        dependencies: [],
        decisions: [
          {
            decision_id: 'DB-D1',
            timestamp: '2026-11-28 12:00:00',
            program_id: 'DB-P1',
            root_work_id: 'DB-W1',
            decider_id: 'DB-E1',
            decision_type: 'Scope change',
            status: 'Approved',
            visibility: 'Internal',
            reverses_id: '',
            decision_text: 'Synthetic DB decision'
          }
        ],
        rules: [{ rule: 'R1', description: 'Only approved decisions trigger actions.' }]
      });

      const seat = await extRepo.createRoleSeat({
        companyId: company.id,
        seatCode: `DB-SEAT-${suffix}`,
        seatType: 'TEAM_LEAD',
        activeUserId: admin.id,
        activeEmployeeId: null
      });
      expect(seat.seatType).toBe('TEAM_LEAD');

      const withTeams = await extRepo.assignTeamsToSeat(
        company.id,
        seat.id,
        ['Operations'],
        admin.id
      );
      expect(withTeams.assignedTeams).toEqual(['Operations']);

      const emps = await workbookRepo.listEmployees(company.id);
      const dbEmp = emps[0];
      await prisma.employee.update({
        where: { id: dbEmp.id },
        data: { userId: successor.id }
      });

      const handedOff = await extRepo.handoffRoleSeat(
        company.id,
        seat.id,
        successor.id,
        dbEmp.id
      );
      expect(handedOff.activeUserId).toBe(successor.id);
      expect(handedOff.assignedTeams).toEqual(['Operations']);

      const progress = await extRepo.upsertWorkExecutionProgress({
        companyId: company.id,
        workCodeOrId: 'DB-W1',
        progressState: 'In_Progress',
        progressPercent: 55,
        note: 'Synthetic DB test progress',
        lastDecisionId: 'DB-D1',
        updatedByEmployeeId: dbEmp.id
      });
      expect(progress.progressPercent).toBe(55);
      expect(adminEmployee.id).toBeTruthy();
    });
  }
);
