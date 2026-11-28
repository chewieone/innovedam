import type { ZodSchema } from 'zod';
import { ApiClientError, type ApiFieldDetail } from './api';

export interface ParsedValidationError {
  message: string;
  details: ApiFieldDetail[];
  fieldErrors: Record<string, string>;
}

export function validateForm<T>(
  schema: ZodSchema<T>,
  payload: unknown
): { ok: true; data: T } | { ok: false; error: ParsedValidationError } {
  const result = schema.safeParse(payload);
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const fieldErrors: Record<string, string> = {};
  const details: ApiFieldDetail[] = result.error.issues.map((issue) => {
    const field = issue.path.length > 0 ? String(issue.path[0]) : undefined;
    if (field && !fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
    return { field, message: issue.message };
  });

  return {
    ok: false,
    error: {
      message: 'Please fix the highlighted fields and try again.',
      details,
      fieldErrors
    }
  };
}

export function extractApiError(err: unknown): ParsedValidationError {
  if (err instanceof ApiClientError) {
    return {
      message: err.message,
      details: err.details,
      fieldErrors: err.fieldErrors
    };
  }
  return {
    message: err instanceof Error ? err.message : 'Unexpected error occurred',
    details: [],
    fieldErrors: {}
  };
}
