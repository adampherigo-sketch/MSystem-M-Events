import { HttpAuthClient } from '../data/http-auth-client.js';
import { getDevelopmentRuntimeConfig } from '../data/runtime-config.js';

const config = getDevelopmentRuntimeConfig();
const form = document.querySelector('#login-form');
const errorElement = document.querySelector('#login-error');
const submitButton = form?.querySelector('button[type="submit"]');

function safeReturnUrl() {
  const returnTo = new URLSearchParams(globalThis.location.search).get('returnTo');
  if (!returnTo || !returnTo.startsWith('/views/events.html')) {
    return '/views/events.html';
  }
  return returnTo;
}

function safeManagerOrigin() {
  const api = new URL(config.adminApi);
  const hostMatches = api.hostname === globalThis.location.hostname;
  if (hostMatches) {
    return globalThis.location.origin;
  }

  if (api.hostname === 'localhost' || api.hostname === '127.0.0.1') {
    return `${globalThis.location.protocol}//${api.hostname}${globalThis.location.port ? `:${globalThis.location.port}` : ''}`;
  }

  return globalThis.location.origin;
}

function showError(message) {
  if (errorElement) errorElement.textContent = message;
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!config.adminApi || form.dataset.busy === 'true') {
    showError('Remote admin access is not configured.');
    return;
  }

  form.dataset.busy = 'true';
  submitButton.disabled = true;
  showError('');

  try {
    const data = new FormData(form);
    const client = new HttpAuthClient({ baseUrl: config.adminApi });
    const { response } = await client.login(data.get('username'), data.get('password'));
    if (!response.ok) {
      showError('Unable to sign in.');
      return;
    }
    globalThis.location.assign(`${safeManagerOrigin()}${safeReturnUrl()}?admin-api=${encodeURIComponent(config.adminApi)}`);
  } catch {
    showError('Unable to connect to the development API.');
  } finally {
    form.dataset.busy = 'false';
    submitButton.disabled = false;
  }
});
