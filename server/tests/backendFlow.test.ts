import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PrismaPendingExtensionRepository } from '../src/repositories/prismaRepositories.js';
import { InMemoryTestBackend } from './helpers/inMemoryRepos.js';
import { buildSyntheticPs02Xlsx } from './helpers/syntheticXlsx.js';

describe('Backend Checkpoint: Auth, Tenant Isolation, Onboarding, Workbook, R1-R5, HR & Team Lead Progress', () => {
  it('enforces tenant isolation, MyGate approval, .xlsx import, R1-R5/R4 redaction, HR handover, and Team Lead progress', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo
    });

    // 1. Register & create Company 1 as Admin
    const adminAgent = request.agent(app);
    const adminReg = await adminAgent.post('/api/v1/auth/register').send({
      email: 'admin@acme.test',
      password: 'Password123!',
      fullName: 'Company Admin'
    });
    expect(adminReg.status).toBe(201);

    const createComp = await adminAgent.post('/api/v1/companies').send({
      name: 'Acme Ops',
      slug: 'acme-ops'
    });
    expect(createComp.status).toBe(201);
    const companyId = createComp.body.company.id as string;

    // 2. Register Ops Manager, Ops Associate, and Outsider -> verify tenant isolation
    const opsMgrAgent = request.agent(app);
    await opsMgrAgent.post('/api/v1/auth/register').send({
      email: 'opsmgr@acme.test',
      password: 'Password123!',
      fullName: 'Ops Manager'
    });

    const outsiderAgent = request.agent(app);
    await outsiderAgent.post('/api/v1/auth/register').send({
      email: 'outsider@other.test',
      password: 'Password123!',
      fullName: 'Outsider'
    });

    const outsiderAttempt = await outsiderAgent.get(`/api/v1/companies/${companyId}/decisions`);
    expect(outsiderAttempt.status).toBe(403);
    expect(outsiderAttempt.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');

    // 3. Admin imports real synthetic .xlsx buffer
    const xlsxBuffer = buildSyntheticPs02Xlsx();
    const importRes = await adminAgent
      .post(`/api/v1/companies/${companyId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(xlsxBuffer);

    expect(importRes.status).toBe(200);
    expect(importRes.body.summary).toMatchObject({
      employeesCount: 4,
      workItemsCount: 3,
      dependenciesCount: 2,
      decisionsCount: 2
    });

    // 4. MyGate onboarding: Ops Manager claims EMP-C (Pending -> blocked -> Approved -> unblocked)
    const joinReqRes = await opsMgrAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({
        requestedTeam: 'Operations',
        requestedRole: 'Manager',
        claimedEmployeeCode: 'EMP-C'
      });
    expect(joinReqRes.status).toBe(201);
    expect(joinReqRes.body.status).toBe('Pending');

    const pendingBlocked = await opsMgrAgent.get(`/api/v1/companies/${companyId}/my-workspace`);
    expect(pendingBlocked.status).toBe(403);
    expect(pendingBlocked.body.error.code).toBe('ONBOARDING_PENDING');

    const approveJoin = await adminAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${joinReqRes.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });
    expect(approveJoin.status).toBe(200);
    expect(approveJoin.body.employee.employeeCode).toBe('EMP-C');

    // Also onboard Ops Associate claiming EMP-D (Internal) to inspect R4 notifications
    const opsAssocAgent = request.agent(app);
    const assocReg = await opsAssocAgent.post('/api/v1/auth/register').send({
      email: 'opsassoc@acme.test',
      password: 'Password123!',
      fullName: 'Ops Associate'
    });
    const assocJoin = await opsAssocAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({
        requestedTeam: 'Operations',
        requestedRole: 'Associate',
        claimedEmployeeCode: 'EMP-D'
      });
    await opsMgrAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${assocJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    // 5. Verify R4 redaction on Decisions, Ripple, and Notifications for Internal Ops Associate
    const assocDecisions = await opsAssocAgent.get(`/api/v1/companies/${companyId}/decisions`);
    expect(assocDecisions.status).toBe(200);
    expect(JSON.stringify(assocDecisions.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    const assocRipple = await opsAssocAgent.get(
      `/api/v1/companies/${companyId}/decisions/DEC-1/ripple`
    );
    expect(assocRipple.status).toBe(200);
    expect(assocRipple.body.decision.isRedacted).toBe(true);
    expect(assocRipple.body.decision.decisionText).toBeNull();
    expect(JSON.stringify(assocRipple.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    const assocNotifs = await opsAssocAgent.get(
      `/api/v1/companies/${companyId}/notifications`
    );
    expect(assocNotifs.status).toBe(200);
    expect(assocNotifs.body.items).toHaveLength(1);
    expect(assocNotifs.body.items[0].isRedacted).toBe(true);
    expect(assocNotifs.body.items[0].decisionText).toBeNull();
    expect(JSON.stringify(assocNotifs.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    // 6. Live decision lifecycle: create Draft (R1 zero notifs) -> Approve -> Reverse (R5)
    const draftRes = await opsMgrAgent.post(`/api/v1/companies/${companyId}/decisions`).send({
      programCode: 'PRG-1',
      rootWorkId: 'WRK-3',
      decisionType: 'Reschedule',
      visibility: 'Internal',
      decisionText: 'Shift Ops Rollout by 2 days'
    });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.status).toBe('Draft');

    const assocNotifsBeforeApprove = await opsAssocAgent.get(
      `/api/v1/companies/${companyId}/notifications`
    );
    expect(assocNotifsBeforeApprove.body.items).toHaveLength(1);

    const approveDec = await opsMgrAgent.post(
      `/api/v1/companies/${companyId}/decisions/${draftRes.body.decisionId}/approve`
    );
    expect(approveDec.status).toBe(200);
    expect(approveDec.body.status).toBe('Approved');

    const assocNotifsAfterApprove = await opsAssocAgent.get(
      `/api/v1/companies/${companyId}/notifications`
    );
    expect(assocNotifsAfterApprove.body.items).toHaveLength(2);

    const revRes = await opsMgrAgent
      .post(`/api/v1/companies/${companyId}/decisions/${draftRes.body.decisionId}/reverse`)
      .send({ decisionText: 'Restore original Ops Rollout date' });
    expect(revRes.status).toBe(201);
    expect(revRes.body.decisionType).toBe('Reverse');

    const assocNotifsAfterRev = await opsAssocAgent.get(
      `/api/v1/companies/${companyId}/notifications`
    );
    const reversedNotif = assocNotifsAfterRev.body.items.find(
      (n: { decisionCode: string }) => n.decisionCode === draftRes.body.decisionId
    );
    expect(reversedNotif.actionState).toBe('Withdrawn_Review');

    // 7. HR explicit team assignment, successor handover, author preservation, and R4 clearance
    const hr1Agent = request.agent(app);
    const hr1Reg = await hr1Agent.post('/api/v1/auth/register').send({
      email: 'hr1@acme.test',
      password: 'Password123!',
      fullName: 'HR One'
    });
    const hr1Join = await hr1Agent
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({ requestedTeam: 'HR', requestedRole: 'Specialist' });
    await adminAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${hr1Join.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Confidential' });

    const hr2Agent = request.agent(app);
    const hr2Reg = await hr2Agent.post('/api/v1/auth/register').send({
      email: 'hr2@acme.test',
      password: 'Password123!',
      fullName: 'HR Two'
    });
    const hr2Join = await hr2Agent
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({ requestedTeam: 'HR', requestedRole: 'Specialist' });
    await adminAgent
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${hr2Join.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    const seatRes = await adminAgent.post(`/api/v1/companies/${companyId}/role-seats`).send({
      seatCode: 'HR-OPS',
      seatType: 'HR',
      activeUserId: hr1Reg.body.id
    });
    expect(seatRes.status).toBe(201);

    const assignTeams = await adminAgent
      .put(`/api/v1/companies/${companyId}/role-seats/${seatRes.body.id}/teams`)
      .send({ teams: ['Operations'] });
    expect(assignTeams.status).toBe(200);

    // HR-1 sees Operations (via full upstream chain from WRK-1 -> WRK-2 -> WRK-3) and is blocked on unassigned Finance
    const hr1Track = await hr1Agent.get(
      `/api/v1/companies/${companyId}/hr/assigned-teams-tracking`
    );
    expect(hr1Track.status).toBe(200);
    expect(hr1Track.body.assignedTeams).toEqual(['Operations']);
    expect(hr1Track.body.trackedDecisions.length).toBeGreaterThanOrEqual(2);
    // HR-1 has Confidential clearance so DEC-1 text is visible
    const dec1ForHr1 = hr1Track.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
    );
    expect(dec1ForHr1.decision.decisionText).toBe('CONFIDENTIAL_SECRET_TEXT_99');

    const hr1Unassigned = await hr1Agent.get(
      `/api/v1/companies/${companyId}/hr/assigned-teams-tracking?team=Finance`
    );
    expect(hr1Unassigned.status).toBe(403);
    expect(hr1Unassigned.body.error.code).toBe('UNASSIGNED_HR_TEAM');

    // 8. Team Lead updates execution progress on WRK-3; HR & Associate cannot
    const assocProgAttempt = await opsAssocAgent
      .patch(`/api/v1/companies/${companyId}/work-items/WRK-3/progress`)
      .send({ progressState: 'In_Progress', progressPercent: 40 });
    expect(assocProgAttempt.status).toBe(403);
    expect(assocProgAttempt.body.error.code).toBe('TEAM_LEAD_REQUIRED');

    const hrProgAttempt = await hr1Agent
      .patch(`/api/v1/companies/${companyId}/work-items/WRK-3/progress`)
      .send({ progressState: 'In_Progress', progressPercent: 40 });
    expect(hrProgAttempt.status).toBe(403);

    const mgrProgUpdate = await opsMgrAgent
      .patch(`/api/v1/companies/${companyId}/work-items/WRK-3/progress`)
      .send({
        progressState: 'In_Progress',
        progressPercent: 60,
        note: 'Rollout runbook updated'
      });
    expect(mgrProgUpdate.status).toBe(200);
    expect(mgrProgUpdate.body.progressState).toBe('In_Progress');

    // 9. Successor HR handover: HR-2 (Internal clearance) inherits tracking view, original decider preserved, R4 enforced!
    const handoffRes = await adminAgent
      .post(`/api/v1/companies/${companyId}/role-seats/${seatRes.body.id}/handoff`)
      .send({ successorUserId: hr2Reg.body.id });
    expect(handoffRes.status).toBe(200);

    const hr2Track = await hr2Agent.get(
      `/api/v1/companies/${companyId}/hr/assigned-teams-tracking`
    );
    expect(hr2Track.status).toBe(200);
    expect(hr2Track.body.assignedTeams).toEqual(['Operations']);
    const dec1ForHr2 = hr2Track.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
    );
    expect(dec1ForHr2.decision.originalAuthorCode).toBe('EMP-A');
    expect(dec1ForHr2.decision.isRedacted).toBe(true);
    expect(dec1ForHr2.decision.decisionText).toBeNull();
    expect(JSON.stringify(hr2Track.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    // Team Lead's progress is preserved for successor HR-2
    expect(dec1ForHr2.affectedAssignedWorkItems[0].executionProgress.progressPercent).toBe(60);
    expect(assocReg.body.id).toBeTruthy();
  });

  it('fails loudly with 501 SCHEMA_DEPENDENCY_PENDING when Prisma extension tables are missing (never mocks success)', async () => {
    const backend = new InMemoryTestBackend();
    const pendingExt = new PrismaPendingExtensionRepository();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: pendingExt
    });

    const adminAgent = request.agent(app);
    await adminAgent.post('/api/v1/auth/register').send({
      email: 'admin2@acme.test',
      password: 'Password123!',
      fullName: 'Admin Two'
    });
    const compRes = await adminAgent.post('/api/v1/companies').send({ name: 'Beta Corp' });
    const companyId = compRes.body.company.id as string;

    const seatsRes = await adminAgent.get(`/api/v1/companies/${companyId}/role-seats`);
    expect(seatsRes.status).toBe(501);
    expect(seatsRes.body.error.code).toBe('SCHEMA_DEPENDENCY_PENDING');
  });
});
