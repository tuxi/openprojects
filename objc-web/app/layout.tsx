import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "objc.com — The Project Marketplace", template: "%s · objc.com" },
  description: "Don't start from scratch. 发现项目，探索源码，创造属于自己的产品。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hans">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
