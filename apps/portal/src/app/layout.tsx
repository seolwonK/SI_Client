import "./globals.css";
import type { Metadata } from "next";
import { Providers } from "@/lib/providers";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "SI 클라이언트 포털",
  description: "요청 접수 · 자동 정리 · 진행 현황",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          as="style"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css"
        />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
