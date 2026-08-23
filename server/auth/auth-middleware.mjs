export function requireAuthentication(authService, request) {
  const session = authService.authenticate(request);
  if (!session) {
    const error = new Error('Authentication required.');
    error.code = 'AUTH_REQUIRED';
    throw error;
  }
  return session;
}

export function validateMutationOrigin(request, adminOrigins) {
  const origin = request.headers.origin;
  if (origin && !adminOrigins.has(origin)) {
    const error = new Error('Origin is not allowed.');
    error.code = 'ORIGIN_NOT_ALLOWED';
    throw error;
  }
}

export function isAuthPath(path) {
  return path === '/api/auth/login' || path === '/api/auth/logout' || path === '/api/auth/session';
}
