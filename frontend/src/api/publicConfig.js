import { apiUrl } from './base';

export async function getPublicConfig() {
  const response = await fetch(apiUrl('/config/public'), { cache: 'no-store' });
  if (!response.ok) throw new Error('Unable to load public configuration.');
  return response.json();
}
