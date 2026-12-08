import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { Header } from "@/components/Header";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces" });

export const metadata: Metadata = {
  title: "Hospital OS · AI-powered Hospital Management System",
  description: "Online OPD tokens, QR check-in, AI clinical scribe, e-prescriptions, lab reports and patient records for one hospital.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${fraunces.variable}`}>
      <body className="min-h-screen font-sans">
        <div className="site-chrome bg-stone-900 px-4 py-1.5 text-center text-xs text-stone-200">
          Demo hospital with fictional doctors. Not for real medical use.
        </div>
        <Header />
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
