import type { Metadata } from "next";
import type { ReactNode } from "react";

import { CookieNotice } from "@/components/cookie-notice";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ahoya",
  description: "Sign in and set up your Ahoya account.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {children}
        <CookieNotice />
      </body>
    </html>
  );
}
