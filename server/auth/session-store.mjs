import { randomBytes } from 'node:crypto';

export class SessionStore {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.sessions = new Map();
  }

  create(username, tenantId) {
    this.removeExpired();
    const id = randomBytes(32).toString('base64url');
    this.sessions.set(id, { username, tenantId, expiresAt: Date.now() + this.ttlMs });
    return { id, username, tenantId, expiresAt: this.sessions.get(id).expiresAt };
  }

  get(id) {
    if (!id) return null;
    const session = this.sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(id);
      return null;
    }
    return session;
  }

  destroy(id) {
    if (id) this.sessions.delete(id);
  }

  removeExpired() {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= Date.now()) this.sessions.delete(id);
    }
  }
}
