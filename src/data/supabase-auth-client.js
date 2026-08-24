const STORAGE_KEY = 'mEventsSupabaseSession';

function normalizeSupabaseUrl(url) {
  if (!url || typeof url !== 'string') {
    throw new TypeError('Supabase auth client requires a URL.');
  }

  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:') {
    throw new TypeError('Supabase auth URL must use https.');
  }

  return parsedUrl.href.endsWith('/') ? parsedUrl.href : `${parsedUrl.href}/`;
}

function toStoredSession(payload) {
  const accessToken = payload?.access_token || payload?.accessToken || null;
  const refreshToken = payload?.refresh_token || payload?.refreshToken || null;

  if (!accessToken || !refreshToken) {
    return null;
  }

  return {
    accessToken,
    refreshToken,
    expiresAt: payload?.expires_at ?? payload?.expiresAt ?? null,
    expiresIn: payload?.expires_in ?? payload?.expiresIn ?? null,
    user: payload?.user ?? null
  };
}

export class SupabaseAuthClient {
  constructor({
    url,
    publishableKey,
    storage = globalThis.sessionStorage,
    timeoutMs = 10000,
    fetchImpl = globalThis.fetch?.bind(globalThis)
  } = {}) {
    this.url = normalizeSupabaseUrl(url);
    this.publishableKey = publishableKey;
    this.storage = storage;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    if (!this.publishableKey || typeof this.publishableKey !== 'string') {
      throw new TypeError('Supabase auth client requires a publishable key.');
    }

    if (typeof this.fetchImpl !== 'function') {
      throw new TypeError('Supabase auth client requires fetch.');
    }

    if (!this.storage || typeof this.storage.getItem !== 'function' || typeof this.storage.setItem !== 'function' || typeof this.storage.removeItem !== 'function') {
      throw new TypeError('Supabase auth client requires a working storage object.');
    }
  }

  readSession() {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    try {
      const session = JSON.parse(raw);
      return session && typeof session === 'object' ? session : null;
    } catch {
      this.storage.removeItem(STORAGE_KEY);
      return null;
    }
  }

  writeSession(session) {
    const nextSession = toStoredSession(session) || session || null;
    if (!nextSession) {
      this.storage.removeItem(STORAGE_KEY);
      return;
    }

    this.storage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
  }

  clearSession() {
    this.storage.removeItem(STORAGE_KEY);
  }

  async request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers = {
        Accept: 'application/json',
        apikey: this.publishableKey,
        ...options.headers
      };

      if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await this.fetchImpl(new URL(path, this.url), {
        ...options,
        headers,
        signal: controller.signal
      });

      const text = await response.text();
      let payload = null;

      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          throw new Error('Supabase auth response was invalid.');
        }
      }

      return { response, payload };
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Supabase auth request timed out.');
      }

      if (error.message === 'Supabase auth response was invalid.') {
        throw error;
      }

      throw new Error('Unable to reach Supabase.');
    } finally {
      clearTimeout(timeout);
    }
  }

  async login(email, password) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPassword) {
      throw new Error('Email and password are required.');
    }

    const { response, payload } = await this.request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({
        email: cleanEmail,
        password: cleanPassword
      })
    });

    if (!response.ok) {
      return { response, payload };
    }

    const session = toStoredSession(payload);
    if (!session) {
      throw new Error('Supabase auth response was invalid.');
    }

    this.writeSession(session);
    return { response, payload };
  }

  async requestPasswordReset(email, redirectTo) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanEmail) {
      throw new Error('Email is required.');
    }

    let redirectUrl;
    try {
      redirectUrl = new URL(redirectTo);
    } catch {
      throw new Error('Password reset redirect URL is invalid.');
    }

    if (!['http:', 'https:'].includes(redirectUrl.protocol)) {
      throw new Error('Password reset redirect URL is invalid.');
    }

    return this.request(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectUrl.href)}`, {
      method: 'POST',
      body: JSON.stringify({
        email: cleanEmail
      })
    });
  }

  acceptRecoverySessionFromUrl(url = globalThis.location?.href) {
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      return {
        authenticated: false,
        recovery: false
      };
    }

    const fragment = new URLSearchParams(parsedUrl.hash.slice(1));
    if (
      fragment.get('type') !== 'recovery' ||
      !fragment.get('access_token') ||
      !fragment.get('refresh_token')
    ) {
      return {
        authenticated: false,
        recovery: false
      };
    }

    let user = null;
    const userValue = fragment.get('user');
    if (userValue) {
      try {
        user = JSON.parse(userValue);
      } catch {
        return {
          authenticated: false,
          recovery: false
        };
      }
    }

    this.writeSession({
      access_token: fragment.get('access_token'),
      refresh_token: fragment.get('refresh_token'),
      expires_in: fragment.get('expires_in'),
      expires_at: fragment.get('expires_at'),
      user
    });

    if (globalThis.history?.replaceState) {
      try {
        parsedUrl.hash = '';
        globalThis.history.replaceState(null, '', parsedUrl.href);
      } catch {
      }
    }

    return {
      authenticated: true,
      recovery: true
    };
  }

  async updatePassword(newPassword) {
    const cleanPassword = typeof newPassword === 'string' ? newPassword : '';
    if (!cleanPassword) {
      throw new Error('Password is required.');
    }

    const accessToken = await this.getAccessToken();
    if (!accessToken) {
      throw new Error('Authentication is required.');
    }

    const result = await this.request('/auth/v1/user', {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        password: cleanPassword
      })
    });

    if (result.response?.ok) {
      this.clearSession();
    }

    return result;
  }

  async session() {
    const storedSession = this.readSession();
    if (!storedSession?.accessToken) {
      return {
        response: null,
        payload: {
          authenticated: false,
          user: null,
          accessToken: null
        }
      };
    }

    const { response, payload } = await this.request('/auth/v1/user', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${storedSession.accessToken}`
      }
    });

    if (response?.ok) {
      return {
        response,
        payload: {
          authenticated: true,
          user: payload || null,
          accessToken: storedSession.accessToken
        }
      };
    }

    if (response?.status === 401 && storedSession.refreshToken) {
      const refreshResult = await this.request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: JSON.stringify({
          refresh_token: storedSession.refreshToken
        })
      });

      if (refreshResult.response?.ok && refreshResult.payload?.access_token) {
        const refreshedSession = toStoredSession({
          ...refreshResult.payload,
          refresh_token: refreshResult.payload.refresh_token || storedSession.refreshToken,
          user: refreshResult.payload.user || storedSession.user || null
        });

        if (refreshedSession) {
          this.writeSession(refreshedSession);
        }

        return {
          response: refreshResult.response,
          payload: {
            authenticated: true,
            user: refreshedSession?.user || storedSession.user || null,
            accessToken: refreshedSession?.accessToken || null
          }
        };
      }

      this.clearSession();
      return {
        response: refreshResult.response || response || null,
        payload: {
          authenticated: false,
          user: null,
          accessToken: null
        }
      };
    }

    if (response && response.status !== 401) {
      throw new Error('Supabase session validation failed.');
    }

    this.clearSession();
    return {
      response: response || null,
      payload: {
        authenticated: false,
        user: null,
        accessToken: null
      }
    };
  }

  async getAccessToken() {
    const { payload } = await this.session();
    return payload?.accessToken || null;
  }

  async logout() {
    const storedSession = this.readSession();
    const accessToken = storedSession?.accessToken || null;

    if (accessToken) {
      try {
        const { response, payload } = await this.request('/auth/v1/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        });
        this.clearSession();
        return { response, payload };
      } catch {
        this.clearSession();
        return {
          response: null,
          payload: {
            authenticated: false,
            user: null,
            accessToken: null
          }
        };
      }
    }

    this.clearSession();
    return {
      response: null,
      payload: {
        authenticated: false,
        user: null,
        accessToken: null
      }
    };
  }
}
