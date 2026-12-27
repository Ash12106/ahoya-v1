import { isSignInConfigured } from "@/auth";
import { PasswordAuthForm } from "@/components/password-auth-form";

export default function Page() {
  return <PasswordAuthForm mode="signin" googleConfigured={isSignInConfigured} />;
}
