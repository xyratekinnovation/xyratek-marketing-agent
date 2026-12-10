import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "./globals.css";

export const metadata: Metadata = {
  title: "Xyratek Growth Engine",
  description: "AI marketing and business development console for Xyratek Innovation",
  other: {
    "claude:search":
      "A clickable mock of an internal sales and marketing console. A growth team reviews AI-drafted outreach emails, browses scored D2C brand leads, builds campaigns and tracks replies, meetings and pipeline. Light grey workspace with a deep teal sidebar, like a CRM or sales engagement dashboard.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
