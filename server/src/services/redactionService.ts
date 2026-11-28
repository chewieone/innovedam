import type {
  Clearance,
  DecisionStatus,
  NotificationActionState,
  RedactedDecisionDto
} from '@innovedam/shared';

export interface DecisionRecord {
  decisionId: string;
  timestamp: string;
  programId: string;
  rootWorkId: string;
  deciderId: string;
  deciderTeam?: string;
  decisionType: string;
  status: DecisionStatus;
  visibility: Clearance;
  reversesId: string | null;
  decisionText: string;
}

export function buildSafeActionContext(params: {
  decisionId: string;
  decisionType: string;
  actionState: NotificationActionState | 'None';
  affectedOpenDeliverables: string[];
  deciderTeam?: string;
}): string {
  const deliverablesText =
    params.affectedOpenDeliverables.length > 0
      ? params.affectedOpenDeliverables.join(', ')
      : 'your assigned deliverables';

  if (params.actionState === 'Withdrawn_Review') {
    return `Confidential reversal (${params.decisionId}): withdraw/review prior action impacting ${deliverablesText}. Coordinate with ${params.deciderTeam ?? 'your manager'}.`;
  }

  if (params.actionState === 'None') {
    return `Draft confidential decision (${params.decisionId}) — no action triggered.`;
  }

  return `Confidential ${params.decisionType.toLowerCase()} decision (${params.decisionId}) impacts open work (${deliverablesText}). Review schedule/dependencies with ${params.deciderTeam ?? 'your manager'}.`;
}

/**
 * Redacts Confidential decisions for Internal clearance per PS-02 R4.
 * The optional `isCompanyAdmin` parameter represents the app-level same-company Admin override
 * (defaults to false so standalone PS-02 rule evaluation remains strictly R4-compliant).
 */
export function redactDecisionForViewer(
  decision: DecisionRecord,
  viewerClearance: Clearance,
  actionState: NotificationActionState | 'None',
  affectedOpenDeliverables: string[] = [],
  isCompanyAdmin = false
): RedactedDecisionDto {
  const mustRedact =
    !isCompanyAdmin &&
    viewerClearance === 'Internal' &&
    decision.visibility === 'Confidential';

  const safeActionContext = buildSafeActionContext({
    decisionId: decision.decisionId,
    decisionType: decision.decisionType,
    actionState,
    affectedOpenDeliverables,
    deciderTeam: decision.deciderTeam
  });

  if (mustRedact) {
    return {
      decisionId: decision.decisionId,
      timestamp: decision.timestamp,
      programId: decision.programId,
      rootWorkId: decision.rootWorkId,
      deciderId: decision.deciderId,
      decisionType: decision.decisionType,
      status: decision.status,
      visibility: decision.visibility,
      reversesId: decision.reversesId,
      isRedacted: true,
      decisionText: null,
      safeActionContext
    };
  }

  return {
    decisionId: decision.decisionId,
    timestamp: decision.timestamp,
    programId: decision.programId,
    rootWorkId: decision.rootWorkId,
    deciderId: decision.deciderId,
    decisionType: decision.decisionType,
    status: decision.status,
    visibility: decision.visibility,
    reversesId: decision.reversesId,
    isRedacted: false,
    decisionText: decision.decisionText,
    safeActionContext: decision.decisionText
  };
}

/**
 * Masks Confidential work-item fields unless viewer has Confidential clearance
 * or is an authenticated Admin of the same company (`isCompanyAdmin = true`).
 * Work-item ownership alone grants NO clearance bypass.
 */
export function redactWorkItemForViewer<
  T extends { deliverable: string; visibility: Clearance; dueDate?: string | null }
>(
  item: T,
  viewerClearance: Clearance,
  isCompanyAdmin = false
): T & { isRedacted: boolean } {
  const mustRedact =
    !isCompanyAdmin &&
    item.visibility === 'Confidential' &&
    viewerClearance === 'Internal';

  if (!mustRedact) {
    return {
      ...item,
      isRedacted: false
    };
  }

  return {
    ...item,
    deliverable: 'Confidential Deliverable',
    ...(Object.prototype.hasOwnProperty.call(item, 'dueDate') ? { dueDate: null } : {}),
    isRedacted: true
  };
}
