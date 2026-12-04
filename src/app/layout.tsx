import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { FairyLights } from "@/components/fairy-lights";
import { Snow } from "@/components/snow";
import "./globals.css";

export const metadata: Metadata = {
  title: "Secret Santa",
  description: "An organiser-blind Secret Santa with a timelocked reveal.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}
    >
      <body className="relative min-h-full flex flex-col">
        <FairyLights />
        {children}
        <Snow />
      </body>
    </html>
  );
}
