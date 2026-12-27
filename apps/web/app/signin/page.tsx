import { connection } from "next/server";

import { isSignInConfigured } from "@/auth";
import { PasswordAuthForm } from "@/components/password-auth-form";

const allowedCallbacks = new Set([
  "/feed",
  "/groups",
  "/messages",
  "/profile",
  "/safety",
  "/stories",
]);

function safeCallbackUrl(value: string | string[] | undefined): string {
  if (typeof value !== "string") return "/profile";
  if (allowedCallbacks.has(value)) return value;
  if (/^\/u\/[a-z0-9_]{3,24}$/.test(value)) return value;
  return "/profile";
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  await connection();
  const { callbackUrl } = await searchParams;
  return (
    <PasswordAuthForm
      mode="signin"
      googleConfigured={isSignInConfigured}
      callbackUrl={safeCallbackUrl(callbackUrl)}
    />
  );
}
