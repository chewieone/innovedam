import { z } from 'zod';

export const ClearanceSchema = z.enum(['Internal', 'Confidential']);
export type Clearance = z.infer<typeof ClearanceSchema>;

export const WorkItemStatusSchema = z.enum(['Open', 'Closed']);
export type WorkItemStatus = z.infer<typeof WorkItemStatusSchema>;

export const DecisionStatusSchema = z.enum(['Draft', 'Approved']);
export type DecisionStatus = z.infer<typeof DecisionStatusSchema>;

export const OnboardingStatusSchema = z.enum(['Pending', 'Approved', 'Rejected']);
export type OnboardingStatus = z.infer<typeof OnboardingStatusSchema>;

export const NotificationActionStateSchema = z.enum(['Active', 'Withdrawn_Review']);
export type NotificationActionState = z.infer<typeof NotificationActionStateSchema>;

export const RoleSeatTypeSchema = z.enum(['HR', 'TEAM_LEAD', 'ROLE_MEMBER']);
export type RoleSeatType = z.infer<typeof RoleSeatTypeSchema>;

export const ExecutionProgressStateSchema = z.enum([
  'Not_Started',
  'In_Progress',
  'Blocked',
  'Completed'
]);
export type ExecutionProgressState = z.infer<typeof ExecutionProgressStateSchema>;

export const ApiErrorDetailSchema = z.object({
  field: z.string().optional(),
  message: z.string()
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(ApiErrorDetailSchema).optional()
  })
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  database: z.enum(['connected', 'disconnected', 'unconfigured']),
  timestamp: z.string()
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const RegisterRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    fullName: z.string().trim().min(2).max(100)
  })
  .strict();
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(1).max(128)
  })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const CreateCompanySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens')
      .optional(),
    adminTeam: z.string().trim().min(1).max(60).optional(),
    adminClearance: ClearanceSchema.optional()
  })
  .strict();
export type CreateCompanyRequest = z.infer<typeof CreateCompanySchema>;

export const CreateEmployeeSchema = z
  .object({
    employeeCode: z.string().trim().min(1).max(40).optional(),
    team: z.string().trim().min(1).max(80),
    role: z.string().trim().min(1).max(80),
    managerId: z.string().trim().min(1).nullable().optional(),
    clearance: ClearanceSchema.optional()
  })
  .strict();
export type CreateEmployeeRequest = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = z
  .object({
    team: z.string().trim().min(1).max(80).optional(),
    role: z.string().trim().min(1).max(80).optional(),
    managerId: z.string().trim().min(1).nullable().optional(),
    clearance: ClearanceSchema.optional()
  })
  .strict();
export type UpdateEmployeeRequest = z.infer<typeof UpdateEmployeeSchema>;

export const CreateOnboardingRequestSchema = z
  .object({
    requestedTeam: z.string().trim().min(1).max(80),
    requestedRole: z.string().trim().min(1).max(80),
    targetManagerId: z.string().trim().min(1).optional(),
    claimedEmployeeCode: z.string().trim().min(1).optional()
  })
  .strict();
export type CreateOnboardingRequest = z.infer<typeof CreateOnboardingRequestSchema>;

export const ReviewOnboardingRequestSchema = z
  .object({
    decision: z.enum(['Approved', 'Rejected']),
    clearance: ClearanceSchema.optional(),
    linkEmployeeCode: z.string().trim().min(1).optional(),
    assignedRole: z.string().trim().min(1).max(80).optional(),
    assignedTeam: z.string().trim().min(1).max(80).optional()
  })
  .strict();
export type ReviewOnboardingRequest = z.infer<typeof ReviewOnboardingRequestSchema>;

export const CreateDecisionSchema = z
  .object({
    decisionCode: z.string().trim().min(1).max(40).optional(),
    programCode: z.string().trim().min(1).max(40),
    rootWorkId: z.string().trim().min(1),
    decisionType: z.string().trim().min(1).max(60),
    visibility: ClearanceSchema,
    decisionText: z.string().trim().min(1).max(2000)
  })
  .strict();
export type CreateDecisionRequest = z.infer<typeof CreateDecisionSchema>;

export const ReverseDecisionSchema = z
  .object({
    decisionCode: z.string().trim().min(1).max(40).optional(),
    decisionText: z.string().trim().min(1).max(2000),
    visibility: ClearanceSchema.optional()
  })
  .strict();
export type ReverseDecisionRequest = z.infer<typeof ReverseDecisionSchema>;

export const CreateRoleSeatSchema = z
  .object({
    seatCode: z.string().trim().min(1).max(60),
    seatType: RoleSeatTypeSchema,
    roleLabel: z.string().trim().min(1).max(80).nullable().optional(),
    activeUserId: z.string().trim().min(1).optional(),
    activeEmployeeId: z.string().trim().min(1).optional()
  })
  .strict();
export type CreateRoleSeatRequest = z.infer<typeof CreateRoleSeatSchema>;

export const AssignSeatTeamsSchema = z
  .object({
    teams: z.array(z.string().trim().min(1).max(80)).max(100)
  })
  .strict();
export type AssignSeatTeamsRequest = z.infer<typeof AssignSeatTeamsSchema>;

export const HandoffRoleSeatSchema = z
  .object({
    successorUserId: z.string().trim().min(1),
    successorEmployeeId: z.string().trim().min(1).optional()
  })
  .strict();
export type HandoffRoleSeatRequest = z.infer<typeof HandoffRoleSeatSchema>;

export const UpdateWorkProgressSchema = z
  .object({
    progressState: ExecutionProgressStateSchema,
    progressPercent: z.number().int().min(0).max(100).optional(),
    note: z.string().trim().max(1000).optional(),
    decisionId: z.string().trim().min(1).optional()
  })
  .strict();
export type UpdateWorkProgressRequest = z.infer<typeof UpdateWorkProgressSchema>;

export const EmployeeRowSchema = z.object({
  employee_id: z.string().trim().min(1),
  team: z.string().trim().min(1),
  role: z.string().trim().min(1),
  manager_id: z.string().trim().optional().default(''),
  clearance: ClearanceSchema
});
export type EmployeeRow = z.infer<typeof EmployeeRowSchema>;

export const WorkItemRowSchema = z.object({
  work_id: z.string().trim().min(1),
  program_id: z.string().trim().min(1),
  deliverable: z.string().trim().min(1),
  owner_id: z.string().trim().min(1),
  team: z.string().trim().min(1),
  status: WorkItemStatusSchema,
  due_date: z.string().trim().min(1),
  visibility: ClearanceSchema
});
export type WorkItemRow = z.infer<typeof WorkItemRowSchema>;

export const DependencyRowSchema = z.object({
  dependent_work_id: z.string().trim().min(1),
  prerequisite_work_id: z.string().trim().min(1),
  relationship: z.string().trim().min(1)
});
export type DependencyRow = z.infer<typeof DependencyRowSchema>;

export const DecisionRowSchema = z.object({
  decision_id: z.string().trim().min(1),
  timestamp: z.string().trim().min(1),
  program_id: z.string().trim().min(1),
  root_work_id: z.string().trim().min(1),
  decider_id: z.string().trim().min(1),
  decision_type: z.string().trim().min(1),
  status: DecisionStatusSchema,
  visibility: ClearanceSchema,
  reverses_id: z.string().trim().optional().default(''),
  decision_text: z.string().trim().min(1)
});
export type DecisionRow = z.infer<typeof DecisionRowSchema>;

export const RuleRowSchema = z.object({
  rule: z.string().trim().min(1),
  description: z.string().trim().min(1)
});
export type RuleRow = z.infer<typeof RuleRowSchema>;

export const WorkbookPayloadSchema = z.object({
  employees: z.array(EmployeeRowSchema).min(1),
  workItems: z.array(WorkItemRowSchema).min(1),
  dependencies: z.array(DependencyRowSchema),
  decisions: z.array(DecisionRowSchema),
  rules: z.array(RuleRowSchema).min(1)
});
export type WorkbookPayload = z.infer<typeof WorkbookPayloadSchema>;

export interface RoleSeatDto {
  id: string;
  companyId: string;
  seatCode: string;
  seatType: RoleSeatType;
  roleLabel: string | null;
  activeUserId: string | null;
  activeEmployeeId: string | null;
  assignedTeams: string[];
}

export interface WorkExecutionProgressDto {
  id: string;
  companyId: string;
  workItemId: string;
  workCode: string;
  team: string;
  lastDecisionId: string | null;
  progressState: ExecutionProgressState;
  progressPercent: number;
  note: string | null;
  updatedByEmployeeId: string;
  updatedByEmployeeCode: string;
  updatedAt: string;
}

export interface WorkItemDto {
  id: string;
  companyId: string;
  workCode: string;
  programCode: string;
  deliverable: string;
  ownerId: string;
  ownerCode: string;
  team: string;
  status: WorkItemStatus;
  dueDate: string | null;
  visibility: Clearance;
  isRedacted: boolean;
  executionProgress: WorkExecutionProgressDto | null;
}

export interface RippleNodeDto {
  workId: string;
  programId: string;
  deliverable: string;
  ownerId: string;
  team: string;
  status: WorkItemStatus;
  visibility: Clearance;
  isRedacted?: boolean;
  hopDepth: number;
  isRoot: boolean;
  isClosedPassThrough: boolean;
  notifiesOwner: boolean;
}

export interface RippleEdgeDto {
  prerequisiteWorkId: string;
  dependentWorkId: string;
  relationship: string;
}

export interface AffectedOwnerNotificationDto {
  recipientEmployeeId: string;
  recipientTeam: string;
  recipientClearance: Clearance;
  affectedOpenWorkIds: string[];
  actionState: NotificationActionState;
  safeActionContext: string;
}

export interface RedactedDecisionDto {
  decisionId: string;
  timestamp: string;
  programId: string;
  rootWorkId: string;
  deciderId: string;
  decisionType: string;
  status: DecisionStatus;
  visibility: Clearance;
  reversesId: string | null;
  isRedacted: boolean;
  decisionText: string | null;
  safeActionContext: string;
}

export interface RippleResponseDto {
  decision: RedactedDecisionDto;
  triggered: boolean;
  actionState: NotificationActionState | 'None';
  reversedDecisionId: string | null;
  affectedNodes: RippleNodeDto[];
  edges: RippleEdgeDto[];
  notifiedOwners: AffectedOwnerNotificationDto[];
}

export interface AuditLogDto {
  id: string;
  companyId: string;
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}
