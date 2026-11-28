import { z } from 'zod';
import { ClearanceSchema, OnboardingStatusSchema } from '@innovedam/shared';

export const RoleSeatTypeSchema = z.enum(['HR', 'TEAM_LEAD']);
export type RoleSeatType = z.infer<typeof RoleSeatTypeSchema>;

export const ExecutionProgressStateSchema = z.enum([
  'Not_Started',
  'In_Progress',
  'Blocked',
  'Completed'
]);
export type ExecutionProgressState = z.infer<typeof ExecutionProgressStateSchema>;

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

export const CreateOnboardingRequestSchema = z
  .object({
    requestedTeam: z.string().trim().min(1).max(80),
    requestedRole: z.string().trim().min(1).max(80),
    targetManagerId: z.string().trim().min(1).optional(),
    claimedEmployeeCode: z.string().trim().min(1).optional()
  })
  .strict();

export const ReviewOnboardingRequestSchema = z
  .object({
    decision: z.enum(['Approved', 'Rejected']),
    clearance: ClearanceSchema.optional(),
    linkEmployeeCode: z.string().trim().min(1).optional(),
    assignedRole: z.string().trim().min(1).max(80).optional(),
    assignedTeam: z.string().trim().min(1).max(80).optional()
  })
  .strict();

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

export const ReverseDecisionSchema = z
  .object({
    decisionCode: z.string().trim().min(1).max(40).optional(),
    decisionText: z.string().trim().min(1).max(2000),
    visibility: ClearanceSchema.optional()
  })
  .strict();

export const CreateRoleSeatSchema = z
  .object({
    seatCode: z.string().trim().min(1).max(60),
    seatType: RoleSeatTypeSchema,
    activeUserId: z.string().trim().min(1).optional(),
    activeEmployeeId: z.string().trim().min(1).optional()
  })
  .strict();

export const AssignSeatTeamsSchema = z
  .object({
    teams: z.array(z.string().trim().min(1).max(80)).max(100)
  })
  .strict();

export const HandoffRoleSeatSchema = z
  .object({
    successorUserId: z.string().trim().min(1),
    successorEmployeeId: z.string().trim().min(1).optional()
  })
  .strict();

export const UpdateWorkProgressSchema = z
  .object({
    progressState: ExecutionProgressStateSchema,
    progressPercent: z.number().int().min(0).max(100).optional(),
    note: z.string().trim().max(1000).optional(),
    decisionId: z.string().trim().min(1).optional()
  })
  .strict();

export { OnboardingStatusSchema };
