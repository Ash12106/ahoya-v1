// Auth.js names the session cookie "__Secure-authjs.session-token" on
// HTTPS and "authjs.session-token" on HTTP, and the cookie name is also
// the JWT salt. Behind a TLS-terminating proxy the request URL seen by
// the app is plain HTTP, so getToken must be told explicitly which name
// to look for or every authenticated BFF call reads as signed out.
// Any HTTPS signal wins: the configured AUTH_URL, the proxy's
// x-forwarded-proto, or the request URL itself.
export function useSecureSessionCookie({ authUrl, forwardedProto, requestUrl } = {}) {
  if (typeof authUrl === "string" && authUrl) {
    try {
      if (new URL(authUrl).protocol === "https:") return true;
    } catch {
      // Fall through to the request signals.
    }
  }
  if (typeof forwardedProto === "string") {
    const first = forwardedProto.split(",")[0]?.trim().toLowerCase();
    if (first === "https") return true;
  }
  if (typeof requestUrl === "string" && requestUrl) {
    try {
      if (new URL(requestUrl).protocol === "https:") return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function sessionCookieName(secureCookie) {
  return secureCookie
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";
}
