import { connection } from "next/server";

import { LegalDocumentPage } from "@/app/legal-document";

// Dynamic rendering lets Next attach the per-request CSP nonce to scripts;
// a static page would ship nonce-less scripts the CSP blocks, leaving
// hydration dead.
export default async function TermsPage() {
  await connection();
  return <LegalDocumentPage fileName="terms-of-service.md" />;
}
