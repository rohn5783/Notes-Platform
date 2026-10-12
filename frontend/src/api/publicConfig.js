import { apiUrl } from './base';

export async function getPublicConfig() {
  const response = await fetch(apiUrl('/config/public'));
  if (!response.ok) throw new Error('Unable to load public configuration.');
  return response.json();
}
