import { SupabaseAuthClient } from '../data/supabase-auth-client.js';

const config = globalThis.M_EVENTS_CONFIG || {};
const form = document.querySelector('#reset-password-form');
const messageElement = document.querySelector('#reset-password-message');
const signInLink = document.querySelector('#sign-in-link');
const forgotPasswordLink = document.querySelector('#forgot-password-link');
const submitButton = form?.querySelector('button[type="submit"]');

function showMessage(message, type = 'error') {
  if (!messageElement) {
    return;
  }

  messageElement.textContent = message;
  messageElement.classList.toggle('is-success', type === 'success');
}

function showInvalidRecovery() {
  if (form) {
    form.hidden = true;
  }
  if (signInLink) {
    signInLink.hidden = false;
  }
  if (forgotPasswordLink) {
    forgotPasswordLink.hidden = false;
  }
  showMessage('This password reset link is invalid or has expired.');
}

document.addEventListener('DOMContentLoaded', () => {
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    showInvalidRecovery();
    return;
  }

  let authClient;
  try {
    authClient = new SupabaseAuthClient({
      url: config.supabaseUrl,
      publishableKey: config.supabasePublishableKey
    });
  } catch {
    showInvalidRecovery();
    return;
  }

  const recovery = authClient.acceptRecoverySessionFromUrl();
  if (!recovery.authenticated || !recovery.recovery) {
    showInvalidRecovery();
    return;
  }

  form.hidden = false;
  signInLink.hidden = true;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.dataset.busy === 'true') {
      return;
    }

    const data = new FormData(form);
    const newPassword = String(data.get('newPassword') || '');
    const confirmPassword = String(data.get('confirmPassword') || '');
    form.dataset.busy = 'true';
    submitButton.disabled = true;
    showMessage('');

    try {
      if (!newPassword || !confirmPassword) {
        showMessage('Enter and confirm your new password.');
        return;
      }

      if (newPassword.length < 8 || confirmPassword.length < 8) {
        showMessage('Your password must be at least 8 characters.');
        return;
      }

      if (newPassword !== confirmPassword) {
        showMessage('Passwords do not match.');
        return;
      }

      const { response } = await authClient.updatePassword(newPassword);
      if (!response?.ok) {
        showMessage('Unable to update your password right now. Please try again.');
        return;
      }

      form.hidden = true;
      forgotPasswordLink.hidden = true;
      signInLink.hidden = false;
      signInLink.textContent = 'Return to sign in';
      showMessage('Your password has been updated.', 'success');
    } catch {
      showMessage('Unable to update your password right now. Please try again.');
    } finally {
      form.dataset.busy = 'false';
      submitButton.disabled = false;
    }
  });
});
