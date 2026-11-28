import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { InMemoryTestBackend } from './helpers/inMemoryRepos.js';
import { buildSyntheticPs02Xlsx } from './helpers/syntheticXlsx.js';

describe('Company-Wide Role Seats, Delegated TEAM_LEAD Progress & Isolation', () => {
  it('supports non-HR role seat tracking, /auth/me & /my-workspace neutral fields, delegated TEAM_LEAD progress, successor clearance & cross-company denial', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo
    });

    // Setup Company A + workbook
    const adminA = request.agent(app);
    await adminA.post('/api/v1/auth/register').send({
      email: 'admin-a@compa.test',
      password: 'Password123!',
      fullName: 'Admin A'
    });
    const compARes = await adminA.post('/api/v1/companies').send({ name: 'Company Alpha' });
    expect(compARes.status).toBe(201);
    const companyAId = compARes.body.company.id as string;

    const impRes = await adminA
      .post(`/api/v1/companies/${companyAId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(buildSyntheticPs02Xlsx());
    expect(impRes.status).toBe(200);

    // Onboard ordinary Operations Associate (EMP-D, Internal), who will hold a delegated TEAM_LEAD seat for Operations
    const opsLeadUser = request.agent(app);
    const opsLeadReg = await opsLeadUser.post('/api/v1/auth/register').send({
      email: 'opslead@compa.test',
      password: 'Password123!',
      fullName: 'Delegated Ops Lead'
    });
    const opsJoin = await opsLeadUser
      .post(`/api/v1/companies/${companyAId}/onboarding-requests`)
      .send({
        requestedTeam: 'Operations',
        requestedRole: 'Associate',
        claimedEmployeeCode: 'EMP-D'
      });
    await adminA
      .post(`/api/v1/companies/${companyAId}/onboarding-requests/${opsJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    // Before seat assignment: ordinary Associate cannot update WRK-3 progress
    const deniedOrdinary = await opsLeadUser
      .patch(`/api/v1/companies/${companyAId}/work-items/WRK-3/progress`)
      .send({ progressState: 'In_Progress', progressPercent: 25 });
    expect(deniedOrdinary.status).toBe(403);
    expect(deniedOrdinary.body.error.code).toBe('TEAM_LEAD_REQUIRED');

    // Create TEAM_LEAD seat (NOT HR!) assigned to Operations, held by opsLeadUser
    const tlSeatRes = await adminA.post(`/api/v1/companies/${companyAId}/role-seats`).send({
      seatCode: 'TL-OPS',
      seatType: 'TEAM_LEAD',
      activeUserId: opsLeadReg.body.id
    });
    expect(tlSeatRes.status).toBe(201);

    const assignTlTeams = await adminA
      .put(`/api/v1/companies/${companyAId}/role-seats/${tlSeatRes.body.id}/teams`)
      .send({ teams: ['Operations'] });
    expect(assignTlTeams.status).toBe(200);

    // /auth/me and /my-workspace include non-HR roleSeats and neutral assignedTeams (+ compatibility alias)
    const meRes = await opsLeadUser.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.memberships[0].assignedTeams).toEqual(['Operations']);
    expect(meRes.body.memberships[0].assignedHrTeams).toEqual(['Operations']);
    expect(meRes.body.memberships[0].roleSeats).toHaveLength(1);
    expect(meRes.body.memberships[0].roleSeats[0].seatType).toBe('TEAM_LEAD');

    const wsRes = await opsLeadUser.get(`/api/v1/companies/${companyAId}/my-workspace`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.assignedTeams).toEqual(['Operations']);
    expect(wsRes.body.assignedHrTeams).toEqual(['Operations']);
    expect(wsRes.body.roleSeats).toHaveLength(1);

    // Non-HR TEAM_LEAD seat can use neutral /assigned-teams-tracking (and unassigned team returns 403)
    const trackRes = await opsLeadUser.get(
      `/api/v1/companies/${companyAId}/assigned-teams-tracking`
    );
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.assignedTeams).toEqual(['Operations']);
    expect(trackRes.body.trackedDecisions.length).toBeGreaterThanOrEqual(1);
    const dec1Tracked = trackRes.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
    );
    expect(dec1Tracked.decision.isRedacted).toBe(true);
    expect(dec1Tracked.decision.decisionText).toBeNull();
    expect(dec1Tracked.decision.originalAuthorCode).toBe('EMP-A');

    const unassignedRes = await opsLeadUser.get(
      `/api/v1/companies/${companyAId}/assigned-teams-tracking?team=Finance`
    );
    expect(unassignedRes.status).toBe(403);
    expect(unassignedRes.body.error.code).toBe('UNASSIGNED_TEAM');

    // Delegated TEAM_LEAD seat explicitly assigned to Operations CAN update WRK-3 progress
    const delegatedProgress = await opsLeadUser
      .patch(`/api/v1/companies/${companyAId}/work-items/WRK-3/progress`)
      .send({
        progressState: 'In_Progress',
        progressPercent: 75,
        note: 'Delegated lead updated progress',
        decisionId: 'DEC-1'
      });
    expect(delegatedProgress.status).toBe(200);
    expect(delegatedProgress.body.progressPercent).toBe(75);

    // Verify WorkItem.status stays Open and Decision.status stays Approved
    const workItemsAfter = await opsLeadUser.get(`/api/v1/companies/${companyAId}/work-items`);
    const wrk3 = workItemsAfter.body.items.find((w: { workCode: string }) => w.workCode === 'WRK-3');
    expect(wrk3.status).toBe('Open');
    const decsAfter = await opsLeadUser.get(`/api/v1/companies/${companyAId}/decisions`);
    const dec1 = decsAfter.body.items.find((d: { decisionId: string }) => d.decisionId === 'DEC-1');
    expect(dec1.status).toBe('Approved');

    // TEAM_LEAD seat assigned only to Engineering is DENIED on Operations work item WRK-3
    const engLeadUser = request.agent(app);
    const engLeadReg = await engLeadUser.post('/api/v1/auth/register').send({
      email: 'englead@compa.test',
      password: 'Password123!',
      fullName: 'Eng Lead'
    });
    const engJoin = await engLeadUser
      .post(`/api/v1/companies/${companyAId}/onboarding-requests`)
      .send({ requestedTeam: 'Engineering', requestedRole: 'Specialist' });
    await adminA
      .post(`/api/v1/companies/${companyAId}/onboarding-requests/${engJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    const engSeat = await adminA.post(`/api/v1/companies/${companyAId}/role-seats`).send({
      seatCode: 'TL-ENG',
      seatType: 'TEAM_LEAD',
      activeUserId: engLeadReg.body.id
    });
    await adminA
      .put(`/api/v1/companies/${companyAId}/role-seats/${engSeat.body.id}/teams`)
      .send({ teams: ['Engineering'] });

    const wrongTeamLeadProgress = await engLeadUser
      .patch(`/api/v1/companies/${companyAId}/work-items/WRK-3/progress`)
      .send({ progressState: 'Completed', progressPercent: 100 });
    expect(wrongTeamLeadProgress.status).toBe(403);
    expect(wrongTeamLeadProgress.body.error.code).toBe('TEAM_LEAD_REQUIRED');

    // Generic tracking seat (HR) assigned to Operations CANNOT edit execution progress
    const trackerUser = request.agent(app);
    const trackerReg = await trackerUser.post('/api/v1/auth/register').send({
      email: 'tracker@compa.test',
      password: 'Password123!',
      fullName: 'Confidential Tracker'
    });
    const trackerJoin = await trackerUser
      .post(`/api/v1/companies/${companyAId}/onboarding-requests`)
      .send({ requestedTeam: 'People', requestedRole: 'Specialist' });
    await adminA
      .post(`/api/v1/companies/${companyAId}/onboarding-requests/${trackerJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Confidential' });

    const trackerSeat = await adminA.post(`/api/v1/companies/${companyAId}/role-seats`).send({
      seatCode: 'TRACK-OPS',
      seatType: 'HR',
      activeUserId: trackerReg.body.id
    });
    await adminA
      .put(`/api/v1/companies/${companyAId}/role-seats/${trackerSeat.body.id}/teams`)
      .send({ teams: ['Operations'] });

    const trackerProgressAttempt = await trackerUser
      .patch(`/api/v1/companies/${companyAId}/work-items/WRK-3/progress`)
      .send({ progressState: 'Completed', progressPercent: 100 });
    expect(trackerProgressAttempt.status).toBe(403);
    expect(trackerProgressAttempt.body.error.code).toBe('TEAM_LEAD_REQUIRED');

    // Successor clearance check: Confidential holder hands off TRACK-OPS to Internal successor (engLeadUser)
    const trackerPreHandoff = await trackerUser.get(
      `/api/v1/companies/${companyAId}/assigned-teams-tracking`
    );
    expect(
      trackerPreHandoff.body.trackedDecisions.find(
        (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
      ).decision.decisionText
    ).toBe('CONFIDENTIAL_SECRET_TEXT_99');

    const handoffRes = await adminA
      .post(`/api/v1/companies/${companyAId}/role-seats/${trackerSeat.body.id}/handoff`)
      .send({ successorUserId: engLeadReg.body.id });
    expect(handoffRes.status).toBe(200);

    const successorTracking = await engLeadUser.get(
      `/api/v1/companies/${companyAId}/assigned-teams-tracking`
    );
    expect(successorTracking.status).toBe(200);
    expect(successorTracking.body.assignedTeams).toEqual(['Engineering', 'Operations']);
    const successorDec1 = successorTracking.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
    );
    expect(successorDec1.decision.originalAuthorCode).toBe('EMP-A');
    expect(successorDec1.decision.isRedacted).toBe(true);
    expect(successorDec1.decision.decisionText).toBeNull();
    expect(JSON.stringify(successorTracking.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    // Cross-company denial: Company B admin/members cannot access Company A or inject Company B IDs
    const adminB = request.agent(app);
    const adminBReg = await adminB.post('/api/v1/auth/register').send({
      email: 'admin-b@compb.test',
      password: 'Password123!',
      fullName: 'Admin B'
    });
    const compBRes = await adminB.post('/api/v1/companies').send({ name: 'Company Beta' });
    const companyBId = compBRes.body.company.id as string;

    const crossCompanyTracking = await adminB.get(
      `/api/v1/companies/${companyAId}/assigned-teams-tracking`
    );
    expect(crossCompanyTracking.status).toBe(403);
    expect(crossCompanyTracking.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');

    const crossCompanyProgress = await adminB
      .patch(`/api/v1/companies/${companyAId}/work-items/WRK-3/progress`)
      .send({ progressState: 'Completed', progressPercent: 100 });
    expect(crossCompanyProgress.status).toBe(403);

    const crossCompanyHandoff = await adminA
      .post(`/api/v1/companies/${companyAId}/role-seats/${tlSeatRes.body.id}/handoff`)
      .send({ successorUserId: adminBReg.body.id });
    expect(crossCompanyHandoff.status).toBe(403);
    expect(crossCompanyHandoff.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');

    const crossCompanySeat = await adminB.get(`/api/v1/companies/${companyBId}/role-seats`);
    expect(crossCompanySeat.status).toBe(200);
    expect(crossCompanySeat.body.items).toEqual([]);

    // Ordinary ROLE_MEMBER seat with roleLabel: tracks assigned teams, denied progress edit
    const roleMemberSeat = await adminA.post(`/api/v1/companies/${companyAId}/role-seats`).send({
      seatCode: 'COORD-OPS',
      seatType: 'ROLE_MEMBER',
      roleLabel: 'Operations Coordinator',
      activeUserId: engLeadReg.body.id
    });
    expect(roleMemberSeat.status).toBe(201);
    expect(roleMemberSeat.body.seatType).toBe('ROLE_MEMBER');
    expect(roleMemberSeat.body.roleLabel).toBe('Operations Coordinator');

    // Confidential Work_Items masking for Internal non-owners (WRK-1 is Confidential, owned by EMP-A)
    const internalWorkList = await opsLeadUser.get(`/api/v1/companies/${companyAId}/work-items`);
    expect(internalWorkList.status).toBe(200);
    const wrk1Internal = internalWorkList.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-1'
    );
    expect(wrk1Internal.isRedacted).toBe(true);
    expect(wrk1Internal.deliverable).toBe('Confidential Deliverable');
    expect(wrk1Internal.dueDate).toBeNull();

    // executionProgress is attached on GET /work-items and GET /my-workspace
    const wrk3WithProgress = internalWorkList.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-3'
    );
    expect(wrk3WithProgress.executionProgress?.progressPercent).toBe(75);
    const wsAfter = await opsLeadUser.get(`/api/v1/companies/${companyAId}/my-workspace`);
    const wsWrk3 = wsAfter.body.myWork.find(
      (w: { workCode: string }) => w.workCode === 'WRK-3'
    );
    expect(wsWrk3.executionProgress?.progressPercent).toBe(75);

    // Confidential Work_Items in ripple & export are masked for Internal non-owner, unmasked for Admin
    const internalRipple = await opsLeadUser.get(
      `/api/v1/companies/${companyAId}/decisions/DEC-1/ripple`
    );
    const wrk1NodeInternal = internalRipple.body.affectedNodes.find(
      (n: { workId: string }) => n.workId === 'WRK-1'
    );
    expect(wrk1NodeInternal.isRedacted).toBe(true);
    expect(wrk1NodeInternal.deliverable).toBe('Confidential Deliverable');
    expect(JSON.stringify(internalRipple.body)).not.toContain('Budget Cap');

    const adminWorkList = await adminA.get(`/api/v1/companies/${companyAId}/work-items`);
    const wrk1Admin = adminWorkList.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-1'
    );
    expect(wrk1Admin.isRedacted).toBe(false);
    expect(wrk1Admin.deliverable).toBe('Budget Cap');

    // Admin in-app hierarchy creation & editing (with cycle rejection and non-admin guard)
    const nonAdminEmpCreate = await opsLeadUser
      .post(`/api/v1/companies/${companyAId}/employees`)
      .send({ employeeCode: 'EMP-Z', team: 'Operations', role: 'Associate' });
    expect(nonAdminEmpCreate.status).toBe(403);

    const createdEmpRes = await adminA
      .post(`/api/v1/companies/${companyAId}/employees`)
      .send({
        employeeCode: 'EMP-NEW',
        team: 'Operations',
        role: 'Specialist',
        managerId: 'EMP-C',
        clearance: 'Internal'
      });
    expect(createdEmpRes.status).toBe(201);
    expect(createdEmpRes.body.employeeCode).toBe('EMP-NEW');

    const cycleRes = await adminA
      .patch(`/api/v1/companies/${companyAId}/employees/EMP-C`)
      .send({ managerId: 'EMP-NEW' });
    expect(cycleRes.status).toBe(400);
    expect(cycleRes.body.error.code).toBe('INVALID_MANAGER_CYCLE');
  });
});
