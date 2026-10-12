// Production uses Vercel's same-origin /api rewrite so session cookies are
// first-party. Keep the direct API override for local development only.
const configuredApiBase = import.meta.env.DEV
  ? import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || ''
  : '';

export const apiBaseUrl = configuredApiBase ? `${configuredApiBase}/api` : '/api';

export function apiUrl(path) {
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
