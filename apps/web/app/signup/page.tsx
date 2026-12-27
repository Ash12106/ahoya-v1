import { connection } from "next/server";

import { isSignInConfigured } from "@/auth";
import { PasswordAuthForm } from "@/components/password-auth-form";

// Dynamic rendering lets Next attach the per-request CSP nonce to scripts;
// a static page would ship nonce-less scripts the CSP blocks, leaving the
// form to submit natively and reload blank.
export default async function Page() {
  await connection();
  return <PasswordAuthForm mode="signup" googleConfigured={isSignInConfigured} />;
}
