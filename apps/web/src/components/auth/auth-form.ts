import { type ApiErrorBody, type CompanyChoice } from '@javob/shared';
import { toApiError, type ApiError } from '@/lib/api';

/** POSTs JSON to one of the web app's own /api/auth/* route handlers. */
export async function postAuth(path: string, body: unknown): Promise<ApiError | null> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return toApiError(503, null);
  }
  if (res.ok) return null;
  const data = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return toApiError(res.status, data);
}

export function companyChoices(error: ApiError): CompanyChoice[] {
  const companies = error.details?.companies;
  return Array.isArray(companies) ? (companies as CompanyChoice[]) : [];
}
