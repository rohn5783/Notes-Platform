import { apiUrl } from './base';

const API_BASE = apiUrl('/seller');

async function readResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Request failed. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

async function sellerRequest(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...(typeof Blob !== 'undefined' && options.body instanceof Blob
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });
  return readResponse(response);
}

export const getSellerDashboard = () => sellerRequest('/dashboard');
export const getSellerNotes = () => sellerRequest('/notes');
export const getSellerOrders = () => sellerRequest('/orders');
export const getSellerPayments = (page = 1) => sellerRequest(`/payments?page=${encodeURIComponent(page)}`);

export function createSellerNote(note) {
  return sellerRequest('/notes', { method: 'POST', body: JSON.stringify(note) });
}

export function updateSellerNote(noteId, note) {
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}`, {
    method: 'PATCH',
    body: JSON.stringify(note),
  });
}

export function uploadSellerNoteCover(noteId, file) {
  const fileExtension = file.name.split('.').pop()?.toLowerCase();
  const contentTypeByExtension = ({
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  });
  const contentType = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    ? file.type
    : contentTypeByExtension[fileExtension];
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}/cover`, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });
}

export function deleteSellerNoteCover(noteId) {
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}/cover`, {
    method: 'DELETE',
  });
}

export function uploadSellerNoteFile(noteId, file) {
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}/file`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
}

export function uploadSellerDemoFile(noteId, file) {
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}/demo-file`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
}

export function deleteSellerNote(noteId) {
  return sellerRequest(`/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' });
}

export function updateSellerProfile(profile) {
  return sellerRequest('/profile', { method: 'PATCH', body: JSON.stringify(profile) });
}

export function sendSupportRequest(ticket) {
  return sellerRequest('/support', { method: 'POST', body: JSON.stringify(ticket) });
}
