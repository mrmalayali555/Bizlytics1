import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './schema';

const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || '';

export const IS_MOCK_MODE = rawApiUrl.length === 0;
export const API_BASE_URL = IS_MOCK_MODE ? '/api/v1' : rawApiUrl.replace(/\/+$/, '');

const TOKEN_STORAGE_KEY = 'bizlytics_jwt_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

const authMiddleware: Middleware = {
  async onRequest({ request }) {
    const token = getAuthToken();
    if (token) {
      request.headers.set('Authorization', `Bearer ${token}`);
    }
    return request;
  },
};

export const apiClient = createClient<paths>({
  baseUrl: API_BASE_URL,
});

apiClient.use(authMiddleware);

export function extractApiErrorMessage(error: unknown, fallback = 'Request failed'): string {
  if (!error) return fallback;
  if (typeof error === 'object' && error !== null && 'error' in error) {
    const nested = (error as { error?: { message?: string } }).error;
    if (nested?.message) return nested.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}
