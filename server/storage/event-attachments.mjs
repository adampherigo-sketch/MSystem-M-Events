import { randomUUID } from 'node:crypto';
import { StorageError, ValidationError } from '../errors.mjs';
import { VALID_ATTACHMENT_TYPES } from '../../src/core/event-model.js';

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

const extensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf'
};

function safeSegment(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'unknown';
}

function validateFile({ type, size }) {
  if (!VALID_ATTACHMENT_TYPES.has(type)) {
    throw new ValidationError('Attachment type is not supported.');
  }
  if (!Number.isInteger(size) || size <= 0 || size > MAX_ATTACHMENT_SIZE) {
    throw new ValidationError('Attachment must be 10 MB or smaller.');
  }
}

function hasValidSignature(type, data) {
  if (type === 'image/jpeg') return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (type === 'image/png') return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP';
  if (type === 'application/pdf') return data.subarray(0, 5).toString() === '%PDF-';
  return false;
}

export class SupabaseEventAttachmentStore {
  constructor({ url, serviceRoleKey, bucket, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
    this.url = url ? new URL(url).href.replace(/\/$/, '') : '';
    this.serviceRoleKey = serviceRoleKey || '';
    this.bucket = bucket || 'event-attachments';
    this.fetchImpl = fetchImpl;
  }

  assertConfigured() {
    if (!this.url || !this.serviceRoleKey || !this.bucket) {
      throw new StorageError();
    }
  }

  objectUrl(path) {
    return `${this.url}/storage/v1/object/${this.bucket}/${path}`;
  }

  publicUrl(path) {
    return `${this.url}/storage/v1/object/public/${this.bucket}/${path}`;
  }

  async upload({ tenantId, eventId, name, type, size, data }) {
    validateFile({ type, size });
    if (!hasValidSignature(type, data)) throw new ValidationError('Attachment content does not match its declared type.');
    this.assertConfigured();

    const originalName = String(name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
    const extension = extensions[type];
    const baseName = originalName.replace(/\.[^.]+$/, '').slice(0, 60) || 'attachment';
    const path = `tenants/${safeSegment(tenantId)}/events/${safeSegment(eventId)}/${baseName}-${randomUUID()}${extension}`;
    const response = await this.fetchImpl(this.objectUrl(path), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
        'Content-Type': type,
        'x-upsert': 'false'
      },
      body: data
    });

    if (!response.ok) {
      throw new StorageError();
    }

    return { name: originalName, type, url: this.publicUrl(path), path, size };
  }

  async delete({ path }) {
    if (!path) return;
    this.assertConfigured();
    const response = await this.fetchImpl(this.objectUrl(path), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey
      }
    });
    if (!response.ok) throw new StorageError();
  }
}