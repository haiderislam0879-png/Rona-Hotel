import { auth } from './firebase.ts';

const SLEEP = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isHtmlPayload(contentType: string, text: string): boolean {
  if (contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = text.trimStart().slice(0, 32).toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

// Token getter kept in memory via Firebase Auth instance (never localStorage)
export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required. Please sign in.');
  }

  const method = (options.method || 'GET').toUpperCase();
  const canRetryWarmup = method === 'GET' || method === 'HEAD';
  const maxAttempts = canRetryWarmup ? 4 : 1;
  let forceTokenRefresh = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const token = await currentUser.getIdToken(forceTokenRefresh);
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let response: Response;
    try {
      response = await fetch(path, { ...options, headers });
    } catch (networkErr: any) {
      if (attempt < maxAttempts) {
        await SLEEP(attempt * 800);
        continue;
      }
      throw new Error(networkErr?.message || 'Unable to reach the Hotel Rona server.');
    }

    const contentType = response.headers.get('content-type') || '';
    const rawText = await response.text();
    const htmlResponse = isHtmlPayload(contentType, rawText);

    // Nginx serves /warmup.html with HTTP 200 or 502/503/504 while the backend is booting
    if (
      canRetryWarmup &&
      attempt < maxAttempts &&
      (response.status === 502 || response.status === 503 || response.status === 504 || (response.ok && htmlResponse))
    ) {
      await SLEEP(attempt * 800);
      continue;
    }

    // Refresh Firebase ID token once if rejected with 401
    if (response.status === 401 && !forceTokenRefresh && attempt < maxAttempts) {
      forceTokenRefresh = true;
      continue;
    }

    if (!response.ok) {
      let errorMsg = `Request failed (${response.status})`;
      if (!htmlResponse && rawText) {
        try {
          const data = JSON.parse(rawText);
          if (data?.error) errorMsg = data.error;
        } catch {
          // ignore non-JSON error body
        }
      } else if (response.status === 403) {
        errorMsg = 'Access denied (403). Your account may be deactivated or lack the required permission.';
      } else if (response.status >= 502) {
        errorMsg = 'The Hotel Rona server is starting up. Please retry in a few seconds.';
      }
      throw new Error(errorMsg);
    }

    if (contentType.includes('text/csv')) {
      return rawText as unknown as T;
    }

    if (htmlResponse) {
      throw new Error('The backend API is still starting up (received HTML instead of JSON). Please retry in a moment.');
    }

    if (!rawText) {
      return {} as T;
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new Error('Received an invalid response format from the server.');
    }
  }

  throw new Error('Unable to reach the Hotel Rona API server.');
}

export async function downloadAuthenticatedCsv(path: string, filename: string): Promise<void> {
  const csv = await apiFetch<string>(path);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatSar(amount: number | string | null | undefined): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('en-SA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function getTodayRiyadh(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getCurrentMonthRiyadh(): string {
  return getTodayRiyadh().slice(0, 7);
}
