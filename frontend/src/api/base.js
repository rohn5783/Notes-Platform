// Use VITE_API_BASE_URL for hosts such as Render that don't apply Vercel's
// same-origin rewrite. When it is unset, use the local/Vercel /api route.
const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || '';

export const apiBaseUrl = configuredApiBase ? `${configuredApiBase}/api` : '/api';

export function apiUrl(path) {
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
