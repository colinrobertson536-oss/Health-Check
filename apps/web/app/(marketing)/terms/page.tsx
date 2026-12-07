import type { Metadata } from "next";
import { Nav } from "@/features/marketing/landing/sections/nav";
import { Footer } from "@/features/marketing/landing/sections/footer";
import { GITHUB_URL } from "@/constants/app";

export const metadata: Metadata = {
  title: "Terms | Health Check",
  description: "Terms for using a self-hosted Health Check installation.",
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-neutral-50">
      <Nav />
      <main className="mx-auto max-w-[720px] px-6 py-16">
        <h1 className="font-display text-[32px] font-bold tracking-[-0.02em] text-neutral-900 mb-2">
          Terms
        </h1>
        <p className="text-[15px] text-neutral-500 mb-10">
          Health Check is free software released under the GNU GPL v3.
        </p>
        <div className="text-[14px] leading-relaxed text-neutral-600 space-y-4">
          <p>
            <strong>Not medical advice.</strong> Health Check is a personal data viewer, not a medical
            device. It does not diagnose, treat, or monitor any condition. Talk to a clinician about your
            health, and call emergency services if you think you are having an emergency.
          </p>
          <p>
            <strong>No warranty.</strong> The software is provided as is, without warranty of any kind, and
            the authors are not liable for any damages arising from its use. See the GPL v3 license in the{" "}
            <a className="underline" href={GITHUB_URL}>source repository</a> for the full text.
          </p>
          <p>
            <strong>Operators.</strong> Whoever runs an installation sets the terms for its users and is
            responsible for security, backups, and compliance with the laws that apply to them.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
