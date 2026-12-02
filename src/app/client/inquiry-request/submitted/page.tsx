"use client";

import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function InquiryThankYouPage() {
  const router = useRouter();

  const handleGoToPortal = () => {
    router.push("/portal");
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 sm:p-6">
      <section className="w-full max-w-[500px] rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <div className="mb-6 flex justify-center">
          <div className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-green-100">
            <Check
              className="h-8 w-8 stroke-[3] text-green-700"
              aria-hidden="true"
            />
          </div>
        </div>

        <h1 className="mb-3 text-3xl font-bold text-[#3B1C6A]">
          Inquiry received
        </h1>

        <p className="mb-6 text-base leading-7 text-slate-700">
          Thank you for contacting PGC Visayas. Our researchers are reviewing
          your request and will get back to you soon.
        </p>

        <div className="mb-5 rounded-xl bg-slate-100 px-5 py-5 text-left">
          <h2 className="mb-2 text-sm font-bold text-slate-900">
            What happens next
          </h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-slate-700">
            <li>We email you a temporary password.</li>
            <li>Log in with your registered email and that password.</li>
            <li>Track the status of your inquiry in the client portal.</li>
          </ol>
        </div>

        <Button
          onClick={handleGoToPortal}
          className="mb-5 h-14 w-full rounded-lg bg-[#3F2073] text-base font-semibold text-white hover:bg-[#32185D] focus-visible:ring-[#3F2073]"
        >
          Go to client portal
        </Button>

        <div className="mb-5 border-t border-slate-200" />

        <h2 className="mb-1 text-base font-semibold text-slate-900">
          Have questions?
        </h2>
        <p className="text-sm text-slate-700">
          Email us at{" "}
          <a
            href="mailto:sequencing.pgc.upvisayas@up.edu.ph"
            className="font-semibold text-[#3F2073] underline"
          >
            sequencing.pgc.upvisayas@up.edu.ph
          </a>
        </p>
      </section>
    </main>
  );
}
