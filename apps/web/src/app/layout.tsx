import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/anek-devanagari";
import "@fontsource-variable/anek-gujarati";
import "@fontsource-variable/anek-bangla";
import "@fontsource-variable/anek-tamil";
import "@fontsource-variable/anek-telugu";
import "@fontsource-variable/anek-kannada";
import "./globals.css";
import { Providers } from "@/components/shared/providers";

export const metadata: Metadata = {
  title: { default: "Paytm Humsafar", template: "%s | Paytm Humsafar" },
  description:
    "An AI second-in-command for Indian business owners. Hackathon prototype with synthetic data and simulated payments.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F7F9FC",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
