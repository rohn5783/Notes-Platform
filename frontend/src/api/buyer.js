import { apiUrl } from './base';
import { getPdfResponseError, isPdfBlob } from '../services/pdfValidation';

const API_BASE = apiUrl('/buyer');

async function readResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Request failed. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

async function buyerRequest(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  return readResponse(response);
}

export const getBuyerNotes = () => buyerRequest('/notes');
export async function getBuyerDemoPreview(noteId) {
  const response = await fetch(`${API_BASE}/notes/${encodeURIComponent(noteId)}/demo-preview`, {
    credentials: 'include',
    headers: { Accept: 'application/pdf' },
  });
  if (!response.ok) {
    const errorBlob = await response.blob();
    throw new Error(await getPdfResponseError(errorBlob, 'Unable to load the free demo.'));
  }
  const pdf = await response.blob();
  if (!(await isPdfBlob(pdf))) {
    throw new Error(await getPdfResponseError(pdf, 'The server did not return a valid demo PDF.'));
  }
  return pdf;
}
export const getBuyerOrders = (page = 1) => buyerRequest(`/orders?page=${encodeURIComponent(page)}`);
export const createNoteCheckout = (noteId, idempotencyKey, promoCode = '') => buyerRequest(
  `/notes/${encodeURIComponent(noteId)}/checkout`,
  {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ promoCode }),
  },
);
export const verifyNoteCheckout = (payment) => buyerRequest('/checkout/verify', {
  method: 'POST',
  body: JSON.stringify(payment),
});
export const updateBuyerProfile = (profile) => buyerRequest('/profile', {
  method: 'PATCH',
  body: JSON.stringify(profile),
});
export const sendBuyerSupportRequest = (ticket) => buyerRequest('/support', {
  method: 'POST',
  body: JSON.stringify(ticket),
});
