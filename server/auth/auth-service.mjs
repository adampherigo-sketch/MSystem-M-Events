import { createHash, timingSafeEqual } from 'node:crypto';
import { SessionStore } from './session-store.mjs';

const SESSION_COOKIE = 'm_events_session';

function hashSecret(value) {
  return createHash('sha256').update(value).digest();
}

function cookieValue(request) {
  const cookies = request.headers.cookie || '';
  const match = cookies.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : null;
}

export class AuthService {
  constructor({ username, password, tenantId = '', ttlMs = 8 * 60 * 60 * 1000, sessionStore = new SessionStore(ttlMs), throttleLimit = 5, throttleCooldownMs = 30 * 1000 } = {}) {
    this.username = username || '';
    this.passwordHash = password ? hashSecret(password) : null;
    this.tenantId = tenantId;
    this.sessions = sessionStore;
    this.throttleLimit = throttleLimit;
    this.throttleCooldownMs = throttleCooldownMs;
    this.failures = new Map();
  }

  hasCredentials() {
    return Boolean(this.username && this.passwordHash);
  }

  login(username, password) {
    const key = String(username || '');
    const failure = this.failures.get(key);
    if (failure && (failure.count >= this.throttleLimit || failure.cooldownUntil > Date.now())) {
      throw new Error('LOGIN_THROTTLED');
    }

    const suppliedHash = hashSecret(String(password || ''));
    const usernameMatches = key === this.username;
    const passwordMatches = this.passwordHash && timingSafeEqual(this.passwordHash, suppliedHash);

    if (!this.hasCredentials() || !usernameMatches || !passwordMatches) {
      const count = (failure?.count || 0) + 1;
      this.failures.set(key, {
        count,
        cooldownUntil: count >= this.throttleLimit ? Date.now() + this.throttleCooldownMs : 0
      });
      throw new Error('LOGIN_FAILED');
    }

    this.failures.delete(key);
    return this.sessions.create(this.username, this.tenantId);
  }

  authenticate(request) {
    return this.sessions.get(cookieValue(request));
  }

  logout(request) {
    this.sessions.destroy(cookieValue(request));
  }

  sessionCookie(id, maxAgeSeconds = 8 * 60 * 60) {
    return `${SESSION_COOKIE}=${encodeURIComponent(id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
  }

  clearedCookie() {
    return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  }
}

export { SESSION_COOKIE };
