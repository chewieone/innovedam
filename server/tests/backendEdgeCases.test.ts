import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PrismaPendingAuditLogRepository } from '../src/repositories/prismaRepositories.js';
import { InMemoryTestBackend } from './helpers/inMemoryRepos.js';
import { buildSyntheticPs02Xlsx } from './helpers/syntheticXlsx.js';

describe('Backend Part 1 Edge Cases, Export (R4), Audit Logs & Security', () => {
  it('handles auth conflicts, invalid credentials, invalid token, and logout', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo
    });

    const reg1 = await request(app).post('/api/v1/auth/register').send({
      email: 'dup@acme.test',
      password: 'Password123!',
      fullName: 'First User'
    });
    expect(reg1.status).toBe(201);

    const regDup = await request(app).post('/api/v1/auth/register').send({
      email: 'dup@acme.test',
      password: 'Password123!',
      fullName: 'Duplicate User'
    });
    expect(regDup.status).toBe(409);
    expect(regDup.body.error.code).toBe('EMAIL_EXISTS');

    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'dup@acme.test',
      password: 'WrongPassword!'
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.error.code).toBe('INVALID_CREDENTIALS');

    const badToken = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', ['ripple_session=invalid.jwt.token']);
    expect(badToken.status).toBe(401);
    expect(badToken.body.error.code).toBe('INVALID_TOKEN');

    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({
      email: 'dup@acme.test',
      password: 'Password123!'
    });
    const logoutRes = await agent.post('/api/v1/auth/logout');
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.loggedOut).toBe(true);

    const afterLogout = await agent.get('/api/v1/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('enforces onboarding rejection, wrong-team manager scope, non-admin import guard, and decision error paths', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo,
      auditLogRepo: {
        listAuditLogs: async (companyId) => [
          {
            id: 'log-1',
            companyId,
            actorUserId: 'usr_1',
            action: 'WORKBOOK_IMPORTED',
            targetType: 'Company',
            targetId: companyId,
            summary: 'Imported synthetic dataset',
            createdAt: new Date().toISOString()
          }
        ]
      }
    });

    const admin = request.agent(app);
    await admin.post('/api/v1/auth/register').send({
      email: 'admin@edge.test',
      password: 'Password123!',
      fullName: 'Edge Admin'
    });
    const comp = await admin.post('/api/v1/companies').send({ name: 'Edge Corp' });
    const companyId = comp.body.company.id as string;

    await admin
      .post(`/api/v1/companies/${companyId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(buildSyntheticPs02Xlsx());

    // Onboard Engineering Manager (EMP-B) and Operations Associate (EMP-D)
    const engMgr = request.agent(app);
    await engMgr.post('/api/v1/auth/register').send({
      email: 'engmgr@edge.test',
      password: 'Password123!',
      fullName: 'Eng Manager'
    });
    const engJoin = await engMgr
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({
        requestedTeam: 'Engineering',
        requestedRole: 'Manager',
        claimedEmployeeCode: 'EMP-B'
      });
    await admin
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${engJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    const opsAssoc = request.agent(app);
    await opsAssoc.post('/api/v1/auth/register').send({
      email: 'ops@edge.test',
      password: 'Password123!',
      fullName: 'Ops Associate'
    });
    const opsJoin = await opsAssoc
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({
        requestedTeam: 'Operations',
        requestedRole: 'Associate',
        claimedEmployeeCode: 'EMP-D'
      });

    // Engineering Manager cannot review an Operations onboarding request
    const wrongMgrReview = await engMgr
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${opsJoin.body.id}/review`)
      .send({ decision: 'Approved' });
    expect(wrongMgrReview.status).toBe(403);
    expect(wrongMgrReview.body.error.code).toBe('FORBIDDEN_ONBOARDING_SCOPE');

    // Admin approves Operations Associate
    await admin
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${opsJoin.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    // Rejected onboarding flow
    const rejectedUser = request.agent(app);
    await rejectedUser.post('/api/v1/auth/register').send({
      email: 'rej@edge.test',
      password: 'Password123!',
      fullName: 'Rejected User'
    });
    const rejReq = await rejectedUser
      .post(`/api/v1/companies/${companyId}/onboarding-requests`)
      .send({ requestedTeam: 'Operations', requestedRole: 'Associate' });
    const rejReview = await admin
      .post(`/api/v1/companies/${companyId}/onboarding-requests/${rejReq.body.id}/review`)
      .send({ decision: 'Rejected' });
    expect(rejReview.status).toBe(200);
    expect(rejReview.body.request.status).toBe('Rejected');

    const rejectedAccess = await rejectedUser.get(`/api/v1/companies/${companyId}/my-workspace`);
    expect(rejectedAccess.status).toBe(403);
    expect(rejectedAccess.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');

    // Non-admin cannot import workbook
    const nonAdminImport = await engMgr
      .post(`/api/v1/companies/${companyId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from('not-a-zip'));
    expect(nonAdminImport.status).toBe(403);
    expect(nonAdminImport.body.error.code).toBe('ADMIN_REQUIRED');

    // Admin sending corrupted .xlsx gets 400 INVALID_XLSX
    const badXlsx = await admin
      .post(`/api/v1/companies/${companyId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from('not-a-zip'));
    expect(badXlsx.status).toBe(400);
    expect(badXlsx.body.error.code).toBe('INVALID_XLSX');

    // Decision error paths: already approved (409), reverse draft (409), associate approve (403)
    const doubleApprove = await engMgr.post(
      `/api/v1/companies/${companyId}/decisions/DEC-1/approve`
    );
    expect(doubleApprove.status).toBe(409);
    expect(doubleApprove.body.error.code).toBe('DECISION_ALREADY_APPROVED');

    const reverseDraft = await engMgr
      .post(`/api/v1/companies/${companyId}/decisions/DEC-2/reverse`)
      .send({ decisionText: 'Attempt reverse draft' });
    expect(reverseDraft.status).toBe(409);
    expect(reverseDraft.body.error.code).toBe('CANNOT_REVERSE_DRAFT');

    const assocApprove = await opsAssoc.post(
      `/api/v1/companies/${companyId}/decisions/DEC-2/approve`
    );
    expect(assocApprove.status).toBe(403);
    expect(assocApprove.body.error.code).toBe('MANAGER_OR_ADMIN_REQUIRED');

    // Work-items filtering & empty team
    const filteredOps = await opsAssoc.get(
      `/api/v1/companies/${companyId}/work-items?team=Operations&status=Open`
    );
    expect(filteredOps.status).toBe(200);
    expect(filteredOps.body.items).toHaveLength(1);
    expect(filteredOps.body.items[0].workCode).toBe('WRK-3');

    const emptyDesign = await opsAssoc.get(
      `/api/v1/companies/${companyId}/work-items?team=Design`
    );
    expect(emptyDesign.status).toBe(200);
    expect(emptyDesign.body.items).toEqual([]);

    // Export JSON & CSV enforce R4 redaction for Internal user
    const exportJson = await opsAssoc.get(
      `/api/v1/companies/${companyId}/decisions/DEC-1/export?format=json`
    );
    expect(exportJson.status).toBe(200);
    expect(exportJson.body.decision.isRedacted).toBe(true);
    expect(exportJson.body.decision.decisionText).toBeNull();
    expect(JSON.stringify(exportJson.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');

    const exportCsv = await opsAssoc.get(
      `/api/v1/companies/${companyId}/decisions/DEC-1/export?format=csv`
    );
    expect(exportCsv.status).toBe(200);
    expect(exportCsv.headers['content-type']).toContain('text/csv');
    expect(exportCsv.text).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');
    expect(exportCsv.text).toContain('"DEC-1"');

    const badFormat = await opsAssoc.get(
      `/api/v1/companies/${companyId}/decisions/DEC-1/export?format=xml`
    );
    expect(badFormat.status).toBe(400);
    expect(badFormat.body.error.code).toBe('VALIDATION_ERROR');

    // Audit logs: Manager/Admin allowed (200), Associate forbidden (403)
    const mgrAudit = await engMgr.get(`/api/v1/companies/${companyId}/audit-logs`);
    expect(mgrAudit.status).toBe(200);
    expect(mgrAudit.body.items).toHaveLength(1);

    const assocAudit = await opsAssoc.get(`/api/v1/companies/${companyId}/audit-logs`);
    expect(assocAudit.status).toBe(403);
    expect(assocAudit.body.error.code).toBe('MANAGER_OR_ADMIN_REQUIRED');
  });

  it('returns 501 SCHEMA_DEPENDENCY_PENDING for audit-logs when DB table is pending', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo,
      auditLogRepo: new PrismaPendingAuditLogRepository()
    });

    const admin = request.agent(app);
    await admin.post('/api/v1/auth/register').send({
      email: 'auditadmin@edge.test',
      password: 'Password123!',
      fullName: 'Audit Admin'
    });
    const comp = await admin.post('/api/v1/companies').send({ name: 'Audit Corp' });

    const res = await admin.get(`/api/v1/companies/${comp.body.company.id}/audit-logs`);
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('SCHEMA_DEPENDENCY_PENDING');
  });
});
