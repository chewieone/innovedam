import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'DemoPass123!';
  const passwordHash = await bcrypt.hash(demoPassword, 10);

  // 1. Synthetic users (idempotent upsert by email)
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin.demo@innovedam.local' },
    update: { passwordHash },
    create: {
      email: 'admin.demo@innovedam.local',
      passwordHash,
      fullName: 'Demo Company Admin',
      isDemo: true
    }
  });

  const confidentialSeatUser = await prisma.user.upsert({
    where: { email: 'hr.demo@innovedam.local' },
    update: { passwordHash },
    create: {
      email: 'hr.demo@innovedam.local',
      passwordHash,
      fullName: 'Demo PeopleOps Specialist',
      isDemo: true
    }
  });

  const leadUser = await prisma.user.upsert({
    where: { email: 'lead.demo@innovedam.local' },
    update: { passwordHash },
    create: {
      email: 'lead.demo@innovedam.local',
      passwordHash,
      fullName: 'Demo Platform Lead',
      isDemo: true
    }
  });

  const coordinatorUser = await prisma.user.upsert({
    where: { email: 'ops.demo@innovedam.local' },
    update: { passwordHash },
    create: {
      email: 'ops.demo@innovedam.local',
      passwordHash,
      fullName: 'Demo Operations Coordinator',
      isDemo: true
    }
  });

  // 2. Synthetic company
  const company = await prisma.company.upsert({
    where: { slug: 'demo-ripple-corp' },
    update: {},
    create: {
      name: 'Demo Ripple Corp',
      slug: 'demo-ripple-corp',
      adminUserId: adminUser.id
    }
  });

  // 3. Synthetic employees
  const adminEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-ADM-01'
      }
    },
    update: { userId: adminUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-ADM-01',
      userId: adminUser.id,
      team: 'Leadership',
      role: 'Manager',
      clearance: 'Confidential'
    }
  });

  const confidentialEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-HR-01'
      }
    },
    update: { userId: confidentialSeatUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-HR-01',
      userId: confidentialSeatUser.id,
      team: 'PeopleOps',
      role: 'Specialist',
      managerId: adminEmployee.id,
      clearance: 'Confidential'
    }
  });

  const leadEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-TL-01'
      }
    },
    update: { userId: leadUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-TL-01',
      userId: leadUser.id,
      team: 'Platform',
      role: 'Manager',
      managerId: adminEmployee.id,
      clearance: 'Internal'
    }
  });

  const coordinatorEmployee = await prisma.employee.upsert({
    where: {
      companyId_employeeCode: {
        companyId: company.id,
        employeeCode: 'EMP-DEMO-OPS-01'
      }
    },
    update: { userId: coordinatorUser.id },
    create: {
      companyId: company.id,
      employeeCode: 'EMP-DEMO-OPS-01',
      userId: coordinatorUser.id,
      team: 'Operations',
      role: 'Associate',
      managerId: adminEmployee.id,
      clearance: 'Internal'
    }
  });

  // 4. RoleSeats across company functions (HR example, TEAM_LEAD, and ordinary ROLE_MEMBER)
  const hrSeat = await prisma.roleSeat.upsert({
    where: {
      companyId_seatCode: {
        companyId: company.id,
        seatCode: 'SEAT-HR-PEOPLEOPS'
      }
    },
    update: {
      activeUserId: confidentialSeatUser.id,
      activeEmployeeId: confidentialEmployee.id,
      roleLabel: 'PeopleOps Partner'
    },
    create: {
      companyId: company.id,
      seatCode: 'SEAT-HR-PEOPLEOPS',
      seatType: 'HR',
      roleLabel: 'PeopleOps Partner',
      activeUserId: confidentialSeatUser.id,
      activeEmployeeId: confidentialEmployee.id
    }
  });

  const leadSeat = await prisma.roleSeat.upsert({
    where: {
      companyId_seatCode: {
        companyId: company.id,
        seatCode: 'SEAT-TL-PLATFORM'
      }
    },
    update: {
      activeUserId: leadUser.id,
      activeEmployeeId: leadEmployee.id,
      roleLabel: 'Platform Team Lead'
    },
    create: {
      companyId: company.id,
      seatCode: 'SEAT-TL-PLATFORM',
      seatType: 'TEAM_LEAD',
      roleLabel: 'Platform Team Lead',
      activeUserId: leadUser.id,
      activeEmployeeId: leadEmployee.id
    }
  });

  const opsSeat = await prisma.roleSeat.upsert({
    where: {
      companyId_seatCode: {
        companyId: company.id,
        seatCode: 'SEAT-OPS-COORD'
      }
    },
    update: {
      activeUserId: coordinatorUser.id,
      activeEmployeeId: coordinatorEmployee.id,
      roleLabel: 'Operations Coordinator'
    },
    create: {
      companyId: company.id,
      seatCode: 'SEAT-OPS-COORD',
      seatType: 'ROLE_MEMBER',
      roleLabel: 'Operations Coordinator',
      activeUserId: coordinatorUser.id,
      activeEmployeeId: coordinatorEmployee.id
    }
  });

  // 5. Explicit team assignments
  for (const assignment of [
    { roleSeatId: hrSeat.id, team: 'Platform' },
    { roleSeatId: leadSeat.id, team: 'Platform' },
    { roleSeatId: opsSeat.id, team: 'Operations' },
    { roleSeatId: opsSeat.id, team: 'Platform' }
  ]) {
    await prisma.hrTeamAssignment.upsert({
      where: {
        roleSeatId_team: {
          roleSeatId: assignment.roleSeatId,
          team: assignment.team
        }
      },
      update: { assignedByUserId: adminUser.id },
      create: {
        companyId: company.id,
        roleSeatId: assignment.roleSeatId,
        team: assignment.team,
        assignedByUserId: adminUser.id
      }
    });
  }

  // 6. Synthetic WorkItems, Dependencies, Decisions (Internal + Confidential), & Progress
  const confWorkItem = await prisma.workItem.upsert({
    where: {
      companyId_workCode: {
        companyId: company.id,
        workCode: 'WRK-DEMO-00'
      }
    },
    update: {},
    create: {
      companyId: company.id,
      workCode: 'WRK-DEMO-00',
      programCode: 'PRG-DEMO',
      deliverable: 'Synthetic Confidential Budget Allocation',
      ownerId: confidentialEmployee.id,
      team: 'PeopleOps',
      status: 'Open',
      dueDate: new Date('2026-12-10T18:00:00+05:30'),
      visibility: 'Confidential'
    }
  });

  const workItem = await prisma.workItem.upsert({
    where: {
      companyId_workCode: {
        companyId: company.id,
        workCode: 'WRK-DEMO-01'
      }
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
      visibility: 'Internal'
    }
  });

  await prisma.dependency.upsert({
    where: {
      companyId_dependentWorkId_prerequisiteWorkId_relationship: {
        companyId: company.id,
        dependentWorkId: workItem.id,
        prerequisiteWorkId: confWorkItem.id,
        relationship: 'requires'
      }
    },
    update: {},
    create: {
      companyId: company.id,
      dependentWorkId: workItem.id,
      prerequisiteWorkId: confWorkItem.id,
      relationship: 'requires'
    }
  });

  const decision = await prisma.decision.upsert({
    where: {
      companyId_decisionCode: {
        companyId: company.id,
        decisionCode: 'DEC-DEMO-01'
      }
    },
    update: {},
    create: {
      companyId: company.id,
      decisionCode: 'DEC-DEMO-01',
      occurredAt: new Date('2026-11-28T10:00:00+05:30'),
      programCode: 'PRG-DEMO',
      rootWorkId: confWorkItem.id,
      deciderId: confidentialEmployee.id,
      decisionType: 'Budget revision',
      status: 'Approved',
      visibility: 'Confidential',
      decisionText: 'Synthetic confidential decision for R4 redaction verification.'
    }
  });

  await prisma.workExecutionProgress.upsert({
    where: { workItemId: workItem.id },
    update: {
      lastDecisionId: decision.id,
      progressState: 'In_Progress',
      progressPercent: 40,
      note: 'Synthetic execution progress seed.',
      updatedByEmployeeId: leadEmployee.id
    },
    create: {
      companyId: company.id,
      workItemId: workItem.id,
      lastDecisionId: decision.id,
      progressState: 'In_Progress',
      progressPercent: 40,
      note: 'Synthetic execution progress seed.',
      updatedByEmployeeId: leadEmployee.id
    }
  });

  console.log(
    'Seeded synthetic company, users (real bcrypt hashes), employees, role seats, team assignments, work items, decision, and execution progress.'
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
