// Staging without a CDN in front cannot present the origin token.
// Only an explicit "true" disables the check; unset or any other
// value keeps production behaviour.
export function originCheckDisabled(env = process.env) {
  return env.ORIGIN_CHECK_DISABLED === "true";
}
