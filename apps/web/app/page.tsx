import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";

import { auth, isSignInConfigured } from "@/auth";
import { AuthButtons } from "@/components/auth-buttons";

export default async function HomePage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;

  return (
    <main className="onboarding-page flex min-h-[100svh] flex-col bg-[#f3efe7] text-[#181715]">
      <header className="onboarding-header">
        <Link className="brand-home rounded-sm" href="/" aria-label="Ahoya home">
          <Image
            src="/ahoya-logo.png"
            alt=""
            width={254}
            height={130}
            priority
            unoptimized
            className="h-9 w-auto sm:h-11"
          />
        </Link>
        <div className="flex items-center gap-4">
          <p className="hidden text-xs font-semibold uppercase tracking-[0.16em] text-[#68645e] sm:block">Ahoya · Account setup</p>
          {session ? (
            <>
              <Link className="onboarding-header-link" href="/profile">Your profile <span aria-hidden="true">↗</span></Link>
              <AuthButtons configured={isSignInConfigured} signedIn />
            </>
          ) : null}
        </div>
      </header>

      <section className="onboarding-main">
        <div className="onboarding-hero">
          <div className="onboarding-copy">
            <p className="eyebrow"><span className="eyebrow-rule" aria-hidden="true" /> A new space, your way</p>
            <h1>{session ? <>Your Ahoya<br className="hidden sm:block" /> starts here.</> : <>Start with<br className="hidden sm:block" /> your own space.</>}</h1>
            <p className="onboarding-lede">
              {session
                ? "Your account is ready. Add the details that will make your profile yours."
                : "Create your account with Google. Then shape a profile that feels like you."}
            </p>
            <div className="onboarding-action">
              {session ? (
                <Link className="primary-action" href="/profile">Continue to your profile <span aria-hidden="true">→</span></Link>
              ) : (
                <AuthButtons configured={isSignInConfigured} />
              )}
              {!session && !isSignInConfigured ? (
                <p className="auth-note" role="status">Google sign-in is not configured yet. Add the OAuth settings to your local environment to enable account creation.</p>
              ) : null}
              <p className="action-caption">{session ? "Step 2 follows your Google sign-in." : "One sign-in. Then profile setup."}</p>
            </div>
          </div>

          <aside className="onboarding-steps" aria-label="Account setup steps">
            <div className="steps-heading">
              <p className="eyebrow">Your first two steps</p>
              <span className="steps-count" aria-hidden="true">01—02</span>
            </div>
            <ol>
              <li className={session ? "setup-step is-done" : "setup-step is-current"}>
                <span className="step-number">01</span>
                <div>
                  <h2>Make your account</h2>
                  <p>{session ? "Signed in with Google" : "Continue with your Google account"}</p>
                </div>
                {session ? <span className="step-mark" aria-label="Complete">✓</span> : <span className="step-mark" aria-hidden="true">↗</span>}
              </li>
              <li className={session ? "setup-step is-current" : "setup-step"}>
                <span className="step-number">02</span>
                <div>
                  <h2>Set up your profile</h2>
                  <p>Choose a username and review your details</p>
                </div>
                <span className="step-mark" aria-hidden="true">→</span>
              </li>
            </ol>
            <p className="steps-footnote">Your profile details are private until you choose to share them.</p>
          </aside>
        </div>
        <div className="onboarding-bottomline">
          <span>AHOYA / PROFILE SETUP</span>
          <span>Designed to begin with you</span>
        </div>
      </section>

      <footer className="onboarding-footer"><span>© Ahoya</span><span>Account creation is currently available with Google.</span></footer>
    </main>
  );
}
