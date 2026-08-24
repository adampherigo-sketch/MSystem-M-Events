import { SupabaseAuthClient } from '../data/supabase-auth-client.js';

const config = globalThis.M_EVENTS_CONFIG || {};
const form = document.querySelector('#forgot-password-form');
const messageElement = document.querySelector('#forgot-password-message');
const submitButton = form?.querySelector('button[type="submit"]');

function showMessage(message, type = 'error') {
  if (!messageElement) {
    return;
  }

  messageElement.textContent = message;
  messageElement.classList.toggle('is-success', type === 'success');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (form.dataset.busy === 'true') {
    return;
  }

  const data = new FormData(form);
  const email = String(data.get('email') || '').trim();
  form.dataset.busy = 'true';
  submitButton.disabled = true;
  showMessage('');

  try {
    if (!config.supabaseUrl || !config.supabasePublishableKey) {
      throw new Error('Password recovery is not configured.');
    }

    const redirectTo = new URL('/views/reset-password.html', globalThis.location.origin).href;
    const authClient = new SupabaseAuthClient({
      url: config.supabaseUrl,
      publishableKey: config.supabasePublishableKey
    });

    await authClient.requestPasswordReset(email, redirectTo);
    showMessage('If an account exists for that email, a password reset link has been sent.', 'success');
  } catch {
    showMessage('Unable to request a password reset right now. Please try again.');
  } finally {
    form.dataset.busy = 'false';
    submitButton.disabled = false;
  }
});
