import type { Metadata, Viewport } from "next";
import "./globals.css";
import { DisclaimerBanner } from "@/components/DisclaimerBanner";
import { BottomNav } from "@/components/BottomNav";
import { CbtOfflineSync } from "@/components/CbtOfflineSync";

export const metadata: Metadata = {
  title: "Nile Archive — Student Study Workspace",
  description:
    "Mobile-first, low-bandwidth course shelves, slide-grounded AI tutor, CBT practice simulator, and theory grader for Nile University of Nigeria students.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100 pb-20 md:pb-6">
        <DisclaimerBanner />
        <CbtOfflineSync />
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-6">{children}</div>
        <BottomNav />
      </body>
    </html>
  );
}
