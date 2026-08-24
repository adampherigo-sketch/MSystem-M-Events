import { SupabaseAuthClient } from '../data/supabase-auth-client.js';

const config = globalThis.M_EVENTS_CONFIG || {};
const form = document.querySelector('#login-form');
const errorElement = document.querySelector('#login-error');
const submitButton = form?.querySelector('button[type="submit"]');

function safeReturnUrl() {
  const raw = new URLSearchParams(globalThis.location.search).get('returnTo');
  if (!raw) {
    return './events.html';
  }

  try {
    const candidate = new URL(raw, globalThis.location.origin);
    if (candidate.origin !== globalThis.location.origin) {
      return './events.html';
    }

    if (!candidate.pathname.startsWith('/views/')) {
      return './events.html';
    }

    return `${candidate.pathname}${candidate.search}${candidate.hash}`;
  } catch {
    return './events.html';
  }
}

function showError(message) {
  if (errorElement) errorElement.textContent = message;
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!config.supabaseUrl || !config.supabasePublishableKey || form.dataset.busy === 'true') {
    showError('Admin access is not configured.');
    return;
  }

  form.dataset.busy = 'true';
  submitButton.disabled = true;
  showError('');

  try {
    const data = new FormData(form);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    const client = new SupabaseAuthClient({
      url: config.supabaseUrl,
      publishableKey: config.supabasePublishableKey
    });

    const { response } = await client.login(email, password);
    if (!response || !response.ok) {
      showError('Unable to sign in.');
      return;
    }

    globalThis.location.assign(safeReturnUrl());
  } catch {
    showError('Unable to connect to the authentication service.');
  } finally {
    form.dataset.busy = 'false';
    submitButton.disabled = false;
  }
});
