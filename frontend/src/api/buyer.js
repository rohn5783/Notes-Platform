import { apiUrl } from './base';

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
