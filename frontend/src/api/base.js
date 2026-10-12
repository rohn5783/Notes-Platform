const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || '';

export const apiBaseUrl = configuredApiBase ? `${configuredApiBase}/api` : '/api';

export function apiUrl(path) {
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
