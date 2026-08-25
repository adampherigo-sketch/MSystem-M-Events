export class SupabaseTokenAuth {
  constructor({ url, publishableKey, tenantRepository = null, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
    this.url = url ? new URL(url).href.replace(/\/$/, '') : '';
    this.publishableKey = publishableKey || '';
    this.tenantRepository = tenantRepository;
    this.fetchImpl = fetchImpl;
  }

  async authenticate(request) {
    const header = request.headers.authorization || '';
    const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token || !this.url || !this.publishableKey) return null;

    try {
      const response = await this.fetchImpl(`${this.url}/auth/v1/user`, {
        headers: {
          Accept: 'application/json',
          apikey: this.publishableKey,
          Authorization: `Bearer ${token}`
        }
      });
      if (!response.ok) return null;

      const user = await response.json().catch(() => null);
      const tenantId = user?.app_metadata?.tenant_id;
      if (!user?.id || typeof tenantId !== 'string' || !tenantId) return null;
      if (this.tenantRepository) await this.tenantRepository.getTenant(tenantId);

      return { username: user.email || user.id, userId: user.id, tenantId, accessToken: token };
    } catch {
      return null;
    }
  }
}