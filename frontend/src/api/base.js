// Local dev can call a separately hosted API directly. Production uses the
// same-origin /api rewrite so the browser keeps session cookies first-party.
const configuredApiBase = import.meta.env.DEV
  ? import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || ''
  : '';

export const apiBaseUrl = configuredApiBase ? `${configuredApiBase}/api` : '/api';

export function apiUrl(path) {
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
