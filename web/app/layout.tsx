import type { Metadata } from "next";
import "./globals.css";
import { VerdictProvider } from "@/lib/store";

export const metadata: Metadata = {
  title: "Verdict — one file in, a typed answer per question",
  description:
    "Upload one file, write a list of questions, and get a typed answer with a confidence for each, in a single call.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <VerdictProvider>{children}</VerdictProvider>
      </body>
    </html>
  );
}
