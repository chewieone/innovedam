import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { computeDecisionRipple, type RippleDataset } from '../src/services/rippleEngine.js';
import { InMemoryTestBackend } from './helpers/inMemoryRepos.js';
import { buildSyntheticPs02Xlsx } from './helpers/syntheticXlsx.js';

function buildConfidentialOwnerDataset(): RippleDataset {
  return {
    employees: [
      { employeeId: 'E-INT-OWN', team: 'Ops', role: 'Specialist', managerId: null, clearance: 'Internal' },
      { employeeId: 'E-CONF', team: 'Security', role: 'Manager', managerId: null, clearance: 'Confidential' }
    ],
    workItems: [
      {
        workId: 'W-CONF-OWNED',
        programId: 'P-1',
        deliverable: 'TOP_SECRET_DELIVERABLE_NAME',
        ownerId: 'E-INT-OWN',
        team: 'Ops',
        status: 'Open',
        dueDate: '2026-12-20',
        visibility: 'Confidential'
      }
    ],
    dependencies: [],
    decisions: [
      {
        decisionId: 'D-CONF',
        timestamp: '2026-11-28 12:00:00',
        programId: 'P-1',
        rootWorkId: 'W-CONF-OWNED',
        deciderId: 'E-CONF',
        deciderTeam: 'Security',
        decisionType: 'Scope change',
        status: 'Approved',
        visibility: 'Confidential',
        reversesId: null,
        decisionText: 'TOP_SECRET_DECISION_BODY'
      }
    ]
  };
}

describe('Confirmed Confidentiality Policy (Admin Override vs. Non-Admin Clearance)', () => {
  it('preserves standalone PS-02 baseline R4 redaction without Admin override', () => {
    const ripple = computeDecisionRipple(buildConfidentialOwnerDataset(), 'D-CONF', 'Internal');

    expect(ripple.decision.isRedacted).toBe(true);
    expect(ripple.decision.decisionText).toBeNull();
    expect(ripple.affectedNodes[0].isRedacted).toBe(true);
    expect(ripple.affectedNodes[0].deliverable).toBe('Confidential Deliverable');
    expect(JSON.stringify(ripple)).not.toContain('TOP_SECRET_DECISION_BODY');
    expect(JSON.stringify(ripple)).not.toContain('TOP_SECRET_DELIVERABLE_NAME');
  });

  it('enforces same-company Admin override, denies owner bypass for Internal non-Admins, allows Confidential members, blocks other-company Admins, and prevents clearance inheritance on handover', async () => {
    const backend = new InMemoryTestBackend();
    const app = createApp({
      authRepo: backend.authRepo,
      companyRepo: backend.companyRepo,
      onboardingRepo: backend.onboardingRepo,
      workbookRepo: backend.workbookRepo,
      extensionRepo: backend.extensionRepo
    });

    // 1. Low-clearance (Internal) Company Alpha Admin
    const adminAlpha = request.agent(app);
    const adminAlphaReg = await adminAlpha.post('/api/v1/auth/register').send({
      email: 'admin-alpha@test.local',
      password: 'Password123!',
      fullName: 'Internal Alpha Admin'
    });
    const compAlphaRes = await adminAlpha.post('/api/v1/companies').send({
      name: 'Alpha Corp',
      adminTeam: 'Leadership',
      adminClearance: 'Internal'
    });
    const alphaId = compAlphaRes.body.company.id as string;

    // Import synthetic workbook (EMP-A/Finance Confidential owns WRK-1 Budget Cap; DEC-1 Confidential)
    await adminAlpha
      .post(`/api/v1/companies/${alphaId}/import-workbook`)
      .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(buildSyntheticPs02Xlsx());

    // Add a Confidential work item owned by EMP-D (who has Internal clearance!) to test ownership non-bypass
    const confOwnedWork = {
      id: 'wrk_conf_owned',
      companyId: alphaId,
      workCode: 'WRK-CONF-OWNED',
      programCode: 'PRG-1',
      deliverable: 'SECRET_AUDIT_DELIVERABLE',
      ownerId: [...backend.employees.values()].find((e) => e.employeeCode === 'EMP-D')!.id,
      ownerCode: 'EMP-D',
      team: 'Operations',
      status: 'Open' as const,
      dueDate: '2026-12-30',
      visibility: 'Confidential' as const
    };
    backend.workItems.set(confOwnedWork.id, confOwnedWork);

    // Give Alpha Admin an assigned seat on Operations & Finance so we can test /assigned-teams-tracking too
    const adminSeat = await adminAlpha.post(`/api/v1/companies/${alphaId}/role-seats`).send({
      seatCode: 'ADM-TRACK',
      seatType: 'ROLE_MEMBER',
      activeUserId: adminAlphaReg.body.id
    });
    await adminAlpha
      .put(`/api/v1/companies/${alphaId}/role-seats/${adminSeat.body.id}/teams`)
      .send({ teams: ['Finance', 'Operations'] });

    // Onboard Internal non-Admin work-item owner (EMP-D)
    const internalOwner = request.agent(app);
    const internalOwnerReg = await internalOwner.post('/api/v1/auth/register').send({
      email: 'internal-owner@test.local',
      password: 'Password123!',
      fullName: 'Internal Work Owner'
    });
    const joinOwner = await internalOwner
      .post(`/api/v1/companies/${alphaId}/onboarding-requests`)
      .send({
        requestedTeam: 'Operations',
        requestedRole: 'Associate',
        claimedEmployeeCode: 'EMP-D'
      });
    await adminAlpha
      .post(`/api/v1/companies/${alphaId}/onboarding-requests/${joinOwner.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Internal' });

    // Onboard Confidential non-Admin member (EMP-A)
    const confMember = request.agent(app);
    const confMemberReg = await confMember.post('/api/v1/auth/register').send({
      email: 'conf-member@test.local',
      password: 'Password123!',
      fullName: 'Confidential Member'
    });
    const joinConf = await confMember
      .post(`/api/v1/companies/${alphaId}/onboarding-requests`)
      .send({
        requestedTeam: 'Finance',
        requestedRole: 'Manager',
        claimedEmployeeCode: 'EMP-A'
      });
    await adminAlpha
      .post(`/api/v1/companies/${alphaId}/onboarding-requests/${joinConf.body.id}/review`)
      .send({ decision: 'Approved', clearance: 'Confidential' });

    // Trigger a Confidential decision targeting WRK-CONF-OWNED so EMP-D gets a notification
    const draftOwned = await confMember.post(`/api/v1/companies/${alphaId}/decisions`).send({
      decisionCode: 'DEC-CONF-OWNED',
      programCode: 'PRG-1',
      rootWorkId: 'WRK-CONF-OWNED',
      decisionType: 'Scope change',
      visibility: 'Confidential',
      decisionText: 'SECRET_DECISION_ON_OWNED_ITEM'
    });
    expect(draftOwned.status).toBe(201);
    await confMember.post(
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/approve`
    );

    // Check 1: Low-clearance (Internal) same-company Admin reads FULL work-item AND decision content everywhere
    const adminWork = await adminAlpha.get(`/api/v1/companies/${alphaId}/work-items`);
    const adminWrk1 = adminWork.body.items.find((w: { workCode: string }) => w.workCode === 'WRK-1');
    const adminWrkOwned = adminWork.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-CONF-OWNED'
    );
    expect(adminWrk1.isRedacted).toBe(false);
    expect(adminWrk1.deliverable).toBe('Budget Cap');
    expect(adminWrk1.dueDate).toBe('2026-12-01');
    expect(adminWrkOwned.isRedacted).toBe(false);
    expect(adminWrkOwned.deliverable).toBe('SECRET_AUDIT_DELIVERABLE');

    const adminDecs = await adminAlpha.get(`/api/v1/companies/${alphaId}/decisions`);
    const adminDec1 = adminDecs.body.items.find(
      (d: { decisionId: string }) => d.decisionId === 'DEC-1'
    );
    expect(adminDec1.isRedacted).toBe(false);
    expect(adminDec1.decisionText).toBe('CONFIDENTIAL_SECRET_TEXT_99');

    const adminRipple = await adminAlpha.get(
      `/api/v1/companies/${alphaId}/decisions/DEC-1/ripple`
    );
    expect(adminRipple.body.decision.isRedacted).toBe(false);
    expect(adminRipple.body.decision.decisionText).toBe('CONFIDENTIAL_SECRET_TEXT_99');
    expect(adminRipple.body.affectedNodes[0].deliverable).toBe('Budget Cap');

    const adminExport = await adminAlpha.get(
      `/api/v1/companies/${alphaId}/decisions/DEC-1/export?format=csv`
    );
    expect(adminExport.text).toContain('Budget Cap');
    expect(adminExport.text).toContain('CONFIDENTIAL_SECRET_TEXT_99');

    const adminTrack = await adminAlpha.get(
      `/api/v1/companies/${alphaId}/assigned-teams-tracking`
    );
    const adminTrackedDec1 = adminTrack.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-1'
    );
    expect(adminTrackedDec1.decision.decisionText).toBe('CONFIDENTIAL_SECRET_TEXT_99');

    // Check 2: Low-clearance non-Admin owner (EMP-D) stays masked even for their OWN Confidential item!
    const ownerWork = await internalOwner.get(`/api/v1/companies/${alphaId}/work-items`);
    const ownerWrkOwned = ownerWork.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-CONF-OWNED'
    );
    expect(ownerWrkOwned.isRedacted).toBe(true);
    expect(ownerWrkOwned.deliverable).toBe('Confidential Deliverable');
    expect(ownerWrkOwned.dueDate).toBeNull();

    const ownerWs = await internalOwner.get(`/api/v1/companies/${alphaId}/my-workspace`);
    const wsOwned = ownerWs.body.myWork.find(
      (w: { workCode: string }) => w.workCode === 'WRK-CONF-OWNED'
    );
    expect(wsOwned.isRedacted).toBe(true);
    expect(wsOwned.deliverable).toBe('Confidential Deliverable');
    expect(JSON.stringify(ownerWs.body)).not.toContain('SECRET_AUDIT_DELIVERABLE');
    expect(JSON.stringify(ownerWs.body)).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');

    const ownerNotifs = await internalOwner.get(`/api/v1/companies/${alphaId}/notifications`);
    expect(JSON.stringify(ownerNotifs.body)).not.toContain('SECRET_AUDIT_DELIVERABLE');
    expect(JSON.stringify(ownerNotifs.body)).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');

    const ownerRipple = await internalOwner.get(
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/ripple`
    );
    expect(ownerRipple.body.decision.isRedacted).toBe(true);
    expect(ownerRipple.body.decision.decisionText).toBeNull();
    expect(ownerRipple.body.affectedNodes[0].deliverable).toBe('Confidential Deliverable');
    expect(JSON.stringify(ownerRipple.body)).not.toContain('SECRET_AUDIT_DELIVERABLE');
    expect(JSON.stringify(ownerRipple.body)).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');

    const ownerExport = await internalOwner.get(
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/export?format=csv`
    );
    expect(ownerExport.text).not.toContain('SECRET_AUDIT_DELIVERABLE');
    expect(ownerExport.text).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');

    // Check 3: Confidential non-Admin member reads full content (including items owned by others)
    const confWork = await confMember.get(`/api/v1/companies/${alphaId}/work-items`);
    const confWrkOwned = confWork.body.items.find(
      (w: { workCode: string }) => w.workCode === 'WRK-CONF-OWNED'
    );
    expect(confWrkOwned.isRedacted).toBe(false);
    expect(confWrkOwned.deliverable).toBe('SECRET_AUDIT_DELIVERABLE');

    const confRipple = await confMember.get(
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/ripple`
    );
    expect(confRipple.body.decision.decisionText).toBe('SECRET_DECISION_ON_OWNED_ITEM');
    expect(confRipple.body.affectedNodes[0].deliverable).toBe('SECRET_AUDIT_DELIVERABLE');

    // Check 4: Handover from Confidential holder to Internal successor does NOT inherit Confidential clearance
    const opsSeat = await adminAlpha.post(`/api/v1/companies/${alphaId}/role-seats`).send({
      seatCode: 'OPS-ROLE',
      seatType: 'ROLE_MEMBER',
      activeUserId: confMemberReg.body.id
    });
    await adminAlpha
      .put(`/api/v1/companies/${alphaId}/role-seats/${opsSeat.body.id}/teams`)
      .send({ teams: ['Operations'] });

    const preHandoffTrack = await confMember.get(
      `/api/v1/companies/${alphaId}/assigned-teams-tracking`
    );
    expect(JSON.stringify(preHandoffTrack.body)).toContain('SECRET_DECISION_ON_OWNED_ITEM');
    expect(JSON.stringify(preHandoffTrack.body)).toContain('SECRET_AUDIT_DELIVERABLE');

    await adminAlpha
      .post(`/api/v1/companies/${alphaId}/role-seats/${opsSeat.body.id}/handoff`)
      .send({ successorUserId: internalOwnerReg.body.id });

    const postHandoffTrack = await internalOwner.get(
      `/api/v1/companies/${alphaId}/assigned-teams-tracking`
    );
    expect(postHandoffTrack.status).toBe(200);
    const trackedOwnedDec = postHandoffTrack.body.trackedDecisions.find(
      (d: { decision: { decisionId: string } }) => d.decision.decisionId === 'DEC-CONF-OWNED'
    );
    expect(trackedOwnedDec.decision.originalAuthorCode).toBe('EMP-A');
    expect(trackedOwnedDec.decision.isRedacted).toBe(true);
    expect(trackedOwnedDec.decision.decisionText).toBeNull();
    expect(trackedOwnedDec.affectedAssignedWorkItems[0].isRedacted).toBe(true);
    expect(trackedOwnedDec.affectedAssignedWorkItems[0].deliverable).toBe('Confidential Deliverable');
    expect(JSON.stringify(postHandoffTrack.body)).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');
    expect(JSON.stringify(postHandoffTrack.body)).not.toContain('SECRET_AUDIT_DELIVERABLE');

    // Check 5: Admin of another company (Beta Corp, Confidential clearance) has ZERO access to Alpha Corp
    const adminBeta = request.agent(app);
    await adminBeta.post('/api/v1/auth/register').send({
      email: 'admin-beta@test.local',
      password: 'Password123!',
      fullName: 'Confidential Beta Admin'
    });
    await adminBeta.post('/api/v1/companies').send({
      name: 'Beta Corp',
      adminClearance: 'Confidential'
    });

    for (const path of [
      `/api/v1/companies/${alphaId}/work-items`,
      `/api/v1/companies/${alphaId}/my-workspace`,
      `/api/v1/companies/${alphaId}/decisions`,
      `/api/v1/companies/${alphaId}/decisions/DEC-1/ripple`,
      `/api/v1/companies/${alphaId}/decisions/DEC-1/export?format=json`,
      `/api/v1/companies/${alphaId}/assigned-teams-tracking`
    ]) {
      const denied = await adminBeta.get(path);
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');
    }

    // Check 6: Caller access and recipient safeActionContext preview stay strictly separated
    // 6a) Admin caller + Internal recipient: Admin keeps full view, Internal recipient's preview stays masked
    for (const url of [
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/ripple`,
      `/api/v1/companies/${alphaId}/decisions/DEC-CONF-OWNED/export?format=json`
    ]) {
      const adminRes = await adminAlpha.get(url);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.decision.isRedacted).toBe(false);
      expect(adminRes.body.decision.decisionText).toBe('SECRET_DECISION_ON_OWNED_ITEM');
      expect(adminRes.body.affectedNodes[0].deliverable).toBe('SECRET_AUDIT_DELIVERABLE');

      const empDPreview = adminRes.body.notifiedOwners.find(
        (n: { recipientEmployeeId: string }) => n.recipientEmployeeId === 'EMP-D'
      );
      expect(empDPreview).toBeDefined();
      expect(empDPreview.recipientClearance).toBe('Internal');
      expect(empDPreview.safeActionContext).toContain('Confidential Deliverable');
      expect(empDPreview.safeActionContext).not.toContain('SECRET_DECISION_ON_OWNED_ITEM');
      expect(empDPreview.safeActionContext).not.toContain('SECRET_AUDIT_DELIVERABLE');
    }

    // 6b) Internal non-Admin caller + Confidential recipient: Confidential recipient's preview stays masked to Internal caller
    for (const url of [
      `/api/v1/companies/${alphaId}/decisions/DEC-1/ripple`,
      `/api/v1/companies/${alphaId}/decisions/DEC-1/export?format=json`
    ]) {
      const internalRes = await internalOwner.get(url);
      expect(internalRes.status).toBe(200);
      expect(internalRes.body.decision.isRedacted).toBe(true);
      expect(internalRes.body.decision.decisionText).toBeNull();

      const empAPreview = internalRes.body.notifiedOwners.find(
        (n: { recipientEmployeeId: string }) => n.recipientEmployeeId === 'EMP-A'
      );
      expect(empAPreview).toBeDefined();
      expect(empAPreview.recipientClearance).toBe('Confidential');
      expect(empAPreview.safeActionContext).toContain('Confidential Deliverable');
      expect(empAPreview.safeActionContext).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');
      expect(empAPreview.safeActionContext).not.toContain('Budget Cap');
      expect(JSON.stringify(internalRes.body)).not.toContain('CONFIDENTIAL_SECRET_TEXT_99');
      expect(JSON.stringify(internalRes.body)).not.toContain('Budget Cap');
    }
  });
});
