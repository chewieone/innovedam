import {
  ApiErrorEnvelopeSchema,
  type Clearance,
  type CreateCompanyRequest,
  type CreateEmployeeRequest,
  type HealthResponse,
  type LoginRequest,
  type OnboardingStatus,
  type RegisterRequest,
  type RoleSeatType,
  type UpdateEmployeeRequest
} from '@innovedam/shared';

export interface ApiFieldDetail {
  field?: string;
  message: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiFieldDetail[];
  readonly fieldErrors: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: ApiFieldDetail[] = []
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.fieldErrors = {};
    for (const detail of details) {
      if (detail.field && !this.fieldErrors[detail.field]) {
        this.fieldErrors[detail.field] = detail.message;
      }
    }
  }
}

export interface AuthUserDto {
  id: string;
  email: string;
  fullName: string;
  clearance: Clearance;
}

export interface CompanyDto {
  id: string;
  name: string;
  slug: string;
  adminUserId: string;
  createdAt: string;
}

export interface EmployeeDto {
  id: string;
  companyId: string;
  employeeCode: string;
  userId: string | null;
  team: string;
  role: string;
  managerId: string | null;
  clearance: Clearance;
}

export interface OnboardingRequestSummaryDto {
  id: string;
  companyId: string;
  requestedTeam: string;
  requestedRole: string;
  targetManagerId: string | null;
  status: OnboardingStatus;
  createdAt: string;
}

export interface RoleSeatSummaryDto {
  id: string;
  seatCode: string;
  seatType: RoleSeatType;
  roleLabel: string | null;
  assignedTeams: string[];
}

export interface MembershipSummaryDto {
  company: CompanyDto;
  isAdmin: boolean;
  employee: EmployeeDto | null;
  latestOnboardingRequest: OnboardingRequestSummaryDto | null;
  assignedTeams: string[];
  roleSeats: RoleSeatSummaryDto[];
  seatCodes: string[];
}

export interface AuthMeDto extends AuthUserDto {
  companyId: string | null;
  employeeId: string | null;
  memberships: MembershipSummaryDto[];
}

export interface CreateCompanyResponse {
  company: CompanyDto;
  adminEmployee: EmployeeDto;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    headers: {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers
    },
    ...init
  });

  const text = await response.text();
  let parsedBody: unknown = null;
  if (text.length > 0) {
    try {
      parsedBody = JSON.parse(text);
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    const envelope = ApiErrorEnvelopeSchema.safeParse(parsedBody);
    if (envelope.success) {
      throw new ApiClientError(
        response.status,
        envelope.data.error.code,
        envelope.data.error.message,
        envelope.data.error.details ?? []
      );
    }
    throw new ApiClientError(
      response.status,
      `HTTP_${response.status}`,
      `Request failed with status ${response.status}`
    );
  }

  return parsedBody as T;
}

export const api = {
  getHealth(): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/health');
  },

  register(input: RegisterRequest): Promise<AuthUserDto> {
    return requestJson<AuthUserDto>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  login(input: LoginRequest): Promise<AuthUserDto> {
    return requestJson<AuthUserDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  logout(): Promise<{ loggedOut: boolean }> {
    return requestJson<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST'
    });
  },

  async getMe(): Promise<AuthMeDto | null> {
    try {
      return await requestJson<AuthMeDto>('/auth/me');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return null;
      }
      throw err;
    }
  },

  async listCompanies(scope: 'all' | 'mine' = 'mine'): Promise<CompanyDto[]> {
    const res = await requestJson<{ items: CompanyDto[] }>(`/companies?scope=${scope}`);
    return res.items;
  },

  createCompany(input: CreateCompanyRequest): Promise<CreateCompanyResponse> {
    return requestJson<CreateCompanyResponse>('/companies', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async listEmployees(companyId: string): Promise<EmployeeDto[]> {
    const res = await requestJson<{ items: EmployeeDto[] }>(
      `/companies/${encodeURIComponent(companyId)}/employees`
    );
    return res.items;
  },

  createEmployee(companyId: string, input: CreateEmployeeRequest): Promise<EmployeeDto> {
    return requestJson<EmployeeDto>(
      `/companies/${encodeURIComponent(companyId)}/employees`,
      {
        method: 'POST',
        body: JSON.stringify(input)
      }
    );
  },

  updateEmployee(
    companyId: string,
    employeeId: string,
    input: UpdateEmployeeRequest
  ): Promise<EmployeeDto> {
    return requestJson<EmployeeDto>(
      `/companies/${encodeURIComponent(companyId)}/employees/${encodeURIComponent(employeeId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input)
      }
    );
  }
};
