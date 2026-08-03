import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Getech Legal", template: "%s · Getech Legal" },
  description: "Single-tenant Legal and Admin operations workspace.",
  robots: { index: false, follow: false }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

