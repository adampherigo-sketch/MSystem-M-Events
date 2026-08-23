function isLocalDevelopmentHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function safeHttpUrl(value) {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value, globalThis.location?.href || 'http://localhost/');
    if (!['http:', 'https:'].includes(url.protocol)) {
      return null;
    }

    const pageHost = globalThis.location?.hostname;
    if ((pageHost === 'localhost' || pageHost === '127.0.0.1')
      && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      url.hostname = pageHost;
    }

    return url.href;
  } catch {
    return null;
  }
}

export function getDevelopmentRuntimeConfig() {
  if (!globalThis.location || !isLocalDevelopmentHost(globalThis.location.hostname)) {
    return { adminApi: null };
  }

  const adminApi = safeHttpUrl(new URLSearchParams(globalThis.location.search).get('admin-api'));
  return { adminApi };
}
