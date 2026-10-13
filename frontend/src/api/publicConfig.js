import { apiUrl } from './base';

export async function getPublicConfig() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(apiUrl('/config/public'), {
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) throw new Error('Unable to load public configuration.');
  return response.json();
}
