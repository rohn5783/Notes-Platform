import { apiUrl } from './base';

const API_BASE = apiUrl('/auth');

async function request(endpoint, options = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    ...options,
  });

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`The API returned a non-JSON response (HTTP ${res.status}). Check the frontend API URL and proxy configuration.`);
  }

  if (!res.ok) {
    const error = new Error(data.message || 'Something went wrong');
    error.status = res.status;
    error.code = data.code;
    throw error;
  }

  return data;
}

export function registerUser({ username, email, password, role, sellerRegistrationCode }) {
  return request('/register', {
    method: 'POST',
    body: JSON.stringify({ username, email, password, role, sellerRegistrationCode }),
  });
}

export function loginUser({ email, password }) {
  return request('/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function googleLoginUser(credential) {
  return request('/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  });
}

export function logoutUser() {
  return request('/logout', { method: 'POST' });
}

export function getMe() {
  return request('/me');
}

export function verifyEmail({ token }) {
  return request('/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
}

export function resendVerification({ email }) {
  return request('/resend-verification', { method: 'POST', body: JSON.stringify({ email }) });
}

export function forgotPassword({ email }) {
  return request('/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function resetPassword({ token, password }) {
  return request('/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
}
