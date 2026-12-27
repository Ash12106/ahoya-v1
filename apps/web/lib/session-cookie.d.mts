export function useSecureSessionCookie(signals?: {
  authUrl?: string | null;
  forwardedProto?: string | null;
  requestUrl?: string | null;
}): boolean;
export function sessionCookieName(secureCookie: boolean): string;
