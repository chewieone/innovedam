import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // 1. Synthetic users (idempotent upsert by email)
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin.demo@innovedam.local' },
    update: {},
    create: {
      email: 'admin.demo@innovedam.local',
      passwordHash: '$2b$10$demoHashPlaceholderDoNotUseInProd000000000000000000',
      fullName: 'Demo Company Admin',
      isDemo: true,
    },
  });

  const hrUser = await prisma.user.upsert({
    where: { email: 'hr.demo@innovedam.local' },
    update: {},
    create: {
      email: 'hr.demo@innovedam.local',
      passwordHash: '$2b$10$demoHashPlaceholderDoNotUseInProd000000000000000000',
      fullName: 'Demo HR Lead',
      isDemo: true,
    },
  });

  const leadUser = await prisma.user.upsert({
    where: { email: 'lead.demo@innovedam.local' },
    update: {},
    create: {
      email: 'lead.demo@innovedam.local',
      passwordHash: '$2b$10$demoHashPlaceholderDoNotUseInProd000000000000000000',
      fullName: 'Demo Team Lead',
      isDemo: true,
    },
  });

  // 2. Synthetic company
  const company = await prisma.company.upsert({
    where: { slug: 'demo-ripple-corp' },
    update: {},
    create: {
      name: 'Demo Ripple Corp',
      slug: 'demo-ripple-corp',
      adminUserId: adminUser.id,
    },
  });

  // 3. Synthetic employees
  const hrEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-HR-01',
      },
    },
    update: { userId: hrUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-HR-01',
      userId: hrUser.id,
      team: 'PeopleOps',
      role: 'HR',
      clearance: 'Confidential',
    },
  });

  const leadEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-TL-01',
      },
    },
    update: { userId: leadUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-TL-01',
      userId: leadUser.id,
      team: 'Platform',
      role: 'Manager',
      clearance: 'Internal',
    },
  });

  // 4. RoleSeats (HR + TEAM_LEAD)
  const hrSeat = await prisma.roleSeat.upsert({
    where: {
      companyId_seatCode: {
        companyId: company.id,
        seatCode: 'SEAT-HR-PEOPLEOPS',
      },
    },
    update: {
      activeUserId: hrUser.id,
      activeEmployeeId: hrEmployee.id,
    },
    create: {
      companyId: company.id,
      seatCode: 'SEAT-HR-PEOPLEOPS',
      seatType: 'HR',
      activeUserId: hrUser.id,
      activeEmployeeId: hrEmployee.id,
    },
  });

  await prisma.roleSeat.upsert({
    where: {
      companyId_seatCode: {
        companyId: company.id,
        seatCode: 'SEAT-TL-PLATFORM',
      },
    },
    update: {
      activeUserId: leadUser.id,
      activeEmployeeId: leadEmployee.id,
    },
    create: {
      companyId: company.id,
      seatCode: 'SEAT-TL-PLATFORM',
      seatType: 'TEAM_LEAD',
      activeUserId: leadUser.id,
      activeEmployeeId: leadEmployee.id,
    },
  });

  // 5. HrTeamAssignment
  await prisma.hrTeamAssignment.upsert({
    where: {
      roleSeatId_team: {
        roleSeatId: hrSeat.id,
        team: 'Platform',
      },
    },
    update: {
      assignedByUserId: adminUser.id,
    },
    create: {
      companyId: company.id,
      roleSeatId: hrSeat.id,
      team: 'Platform',
      assignedByUserId: adminUser.id,
    },
  });

  // 6. WorkItem + Decision + WorkExecutionProgress
  const workItem = await prisma.workItem.upsert({
    where: {
      companyId_workCode: {
        companyId: company.id,
        workCode: 'WRK-DEMO-01',
      },
    },
    update: {},
    create: {
      companyId: company.id,
      workCode: 'WRK-DEMO-01',
      programCode: 'PRG-DEMO',
      deliverable: 'Synthetic API contract alignment',
      ownerId: leadEmployee.id,
      team: 'Platform',
      status: 'Open',
      dueDate: new Date('2026-12-15T18:00:00+05:30'),
      visibility: 'Internal',
    },
  });

  const decision = await prisma.decision.upsert({
    where: {
      companyId_decisionCode: {
        companyId: company.id,
        decisionCode: 'DEC-DEMO-01',
      },
    },
    update: {},
    create: {
      companyId: company.id,
      decisionCode: 'DEC-DEMO-01',
      occurredAt: new Date('2026-11-28T10:00:00+05:30'),
      programCode: 'PRG-DEMO',
      rootWorkId: workItem.id,
      deciderId: leadEmployee.id,
      decisionType: 'Scope_Change',
      status: 'Approved',
      visibility: 'Internal',
      decisionText: 'Synthetic approved decision for seed verification.',
    },
  });

  await prisma.workExecutionProgress.upsert({
    where: { workItemId: workItem.id },
    update: {
      lastDecisionId: decision.id,
      progressState: 'In_Progress',
      progressPercent: 40,
      note: 'Synthetic execution progress seed.',
      updatedByEmployeeId: leadEmployee.id,
    },
    create: {
      companyId: company.id,
      workItemId: workItem.id,
      lastDecisionId: decision.id,
      progressState: 'In_Progress',
      progressPercent: 40,
      note: 'Synthetic execution progress seed.',
      updatedByEmployeeId: leadEmployee.id,
    },
  });

  console.log('Seeded synthetic company, users, employees, role seats, HR team assignment, work item, decision, and execution progress.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
