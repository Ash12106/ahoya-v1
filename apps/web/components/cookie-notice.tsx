"use client";

import { useEffect, useState } from "react";

const cookieName = "ahoya_cookie_notice";

export function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(!document.cookie.split("; ").some((item) => item.startsWith(`${cookieName}=`)));
  }, []);

  function acknowledge() {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${cookieName}=acknowledged; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <aside
      aria-label="Cookie information"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-3xl flex-col gap-3 border border-[#d4d4d1] bg-[#fffefa] p-4 shadow-[0_20px_55px_-36px_rgba(0,0,0,0.55)] sm:inset-x-4 sm:bottom-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-6"
      role="region"
    >
      <p className="max-w-2xl text-sm leading-6 text-[#41433f]">
        Ahoya uses essential cookies for sign-in and security. Optional analytics cookies are not
        active. Read our <a className="font-semibold text-[#a90000] underline underline-offset-4" href="/cookies">cookie details</a>.
      </p>
      <button
        className="shrink-0 border border-[#a90000] bg-[#a90000] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#850000]"
        onClick={acknowledge}
        type="button"
      >
        Got it
      </button>
    </aside>
  );
}
