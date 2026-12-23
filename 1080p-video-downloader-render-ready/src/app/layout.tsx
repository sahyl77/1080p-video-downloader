import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "VidGrab — Full HD 1080p Video Downloader",
  description: "Paste a video link and download it in Full HD 1080p MP4.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#07070d] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
