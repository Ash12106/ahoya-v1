import assert from "node:assert/strict";
import test from "node:test";

import {
  sessionCookieName,
  useSecureSessionCookie,
} from "../lib/session-cookie.mjs";

test("HTTPS deployment reads the __Secure- session cookie", () => {
  const secure = useSecureSessionCookie({
    authUrl: "https://ahoya.example",
    forwardedProto: "https",
    requestUrl: "http://internal:3000/api/profile",
  });
  assert.equal(secure, true);
  assert.equal(sessionCookieName(secure), "__Secure-authjs.session-token");
});

test("forwarded HTTPS alone selects the __Secure- cookie behind a proxy", () => {
  assert.equal(
    useSecureSessionCookie({
      forwardedProto: "https, http",
      requestUrl: "http://internal:3000/api/profile",
    }),
    true,
  );
});

test("plain HTTP development keeps the unprefixed cookie", () => {
  const secure = useSecureSessionCookie({
    authUrl: "http://localhost:3000",
    requestUrl: "http://localhost:3000/api/profile",
  });
  assert.equal(secure, false);
  assert.equal(sessionCookieName(secure), "authjs.session-token");
  assert.equal(useSecureSessionCookie(), false);
  assert.equal(
    useSecureSessionCookie({ authUrl: "not a url", forwardedProto: "http" }),
    false,
  );
});

test("getToken reads an HTTPS session cookie only with secureCookie set", async () => {
  const { encode, getToken } = await import("next-auth/jwt");
  const secret = "unit-test-secret-unit-test-secret";
  const apiSessionToken = "a".repeat(43);
  const jwt = await encode({
    token: { apiSessionToken },
    secret,
    salt: sessionCookieName(true),
  });
  // Shape of a production request behind the TLS-terminating proxy:
  // internal HTTP URL, HTTPS only in AUTH_URL / x-forwarded-proto.
  const req = {
    headers: { cookie: `${sessionCookieName(true)}=${jwt}` },
    url: "http://internal:3000/api/profile",
  };
  const secureCookie = useSecureSessionCookie({
    authUrl: "https://ahoya.example",
    forwardedProto: "https",
    requestUrl: req.url,
  });
  const token = await getToken({ req, secret, secureCookie });
  assert.equal(token?.apiSessionToken, apiSessionToken);
  // The pre-fix call (no secureCookie) is the bug: it finds nothing.
  assert.equal(await getToken({ req, secret }), null);
});
