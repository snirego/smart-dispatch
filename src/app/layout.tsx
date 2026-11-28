import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ConfirmHost } from "@/components/ui/confirm";

export const metadata: Metadata = {
  title: "Smart Dispatch",
  description: "Type the caller's zip code. Get the best technician and time. Book it.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F3F6F5" }, { media: "(prefers-color-scheme: dark)", color: "#0E1513" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Inter:wght@400;500;600;700&display=swap" />
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("sd-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}` }} />
      </head>
      <body>{children}<ConfirmHost /></body>
    </html>
  );
}
