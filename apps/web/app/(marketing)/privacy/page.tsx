import type { Metadata } from "next";
import { Nav } from "@/features/marketing/landing/sections/nav";
import { Footer } from "@/features/marketing/landing/sections/footer";
import { GITHUB_URL } from "@/constants/app";

export const metadata: Metadata = {
  title: "Privacy | Health Check",
  description: "How a self-hosted Health Check installation handles your data.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-neutral-50">
      <Nav />
      <main className="mx-auto max-w-[720px] px-6 py-16">
        <h1 className="font-display text-[32px] font-bold tracking-[-0.02em] text-neutral-900 mb-2">
          Privacy
        </h1>
        <p className="text-[15px] text-neutral-500 mb-10">
          Health Check is open-source software that you run yourself.
        </p>
        <div className="text-[14px] leading-relaxed text-neutral-600 space-y-4">
          <p>
            The project&apos;s authors do not host this application and never receive your data. Whoever
            deploys this installation (the operator) controls the database, the uploaded files, and any
            connected services, and is responsible for how that data is handled.
          </p>
          <p>
            Data stored by the app can include account details, health records you upload, WHOOP data you
            connect, and heart-rate readings you record. Connected-service tokens are encrypted at rest with
            the operator&apos;s <code>ENCRYPTION_KEY</code>. If AI features are enabled, text from your records
            is sent to the AI provider the operator configured.
          </p>
          <p>
            If you are a user of someone else&apos;s installation, ask that operator how long data is kept and
            how to delete it. If you are the operator, publish your own contact details and retention terms
            here before inviting other people to use your deployment.
          </p>
          <p>
            Source code and issue tracker: <a className="underline" href={GITHUB_URL}>{GITHUB_URL}</a>
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
