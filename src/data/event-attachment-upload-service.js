import { VALID_ATTACHMENT_TYPES } from '../core/event-model.js';

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

export function validateAttachmentFile(file) {
  if (!file || typeof file !== 'object') {
    return 'Choose an attachment file.';
  }

  if (!VALID_ATTACHMENT_TYPES.has(file.type)) {
    return 'Attachment must be a JPEG, PNG, WebP, or PDF file.';
  }

  if (file.size > MAX_ATTACHMENT_SIZE) {
    return 'Attachment must be 10 MB or smaller.';
  }

  return '';
}

export function createEventAttachmentUploadService({ upload } = {}) {
  return {
    async uploadAttachment({ tenantId, eventId, file }) {
      const validationMessage = validateAttachmentFile(file);
      if (validationMessage) {
        throw new Error(validationMessage);
      }

      if (typeof upload !== 'function') {
        throw new Error('Event attachments are not configured for this environment.');
      }

      return upload({
        tenantId: String(tenantId || ''),
        eventId: String(eventId || ''),
        file
      });
    }
  };
}

export function createHttpEventAttachmentService({ baseUrl, getAccessToken = null, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const root = new URL(baseUrl, globalThis.location?.href || 'http://localhost/');
  if (!root.href.endsWith('/')) root.href += '/';
  async function request(eventId, options) {
    const accessToken = typeof getAccessToken === 'function' ? await getAccessToken() : null;
    const response = await fetchImpl(new URL(`events/${encodeURIComponent(eventId)}/attachment`, root), {
      ...options,
      credentials: 'include',
      headers: {
        ...options.headers,
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
      }
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error?.message || 'Unable to update event attachment.');
    return payload;
  }

  return {
    async uploadAttachment({ eventId, file }) {
      const validationMessage = validateAttachmentFile(file);
      if (validationMessage) throw new Error(validationMessage);
      const formData = new FormData();
      formData.append('file', file, file.name);
      const payload = await request(eventId, { method: 'POST', body: formData });
      return payload.attachment;
    },
    async deleteAttachment(eventId, path) {
      await request(eventId, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path })
      });
    }
  };
}