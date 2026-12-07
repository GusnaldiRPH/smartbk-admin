import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Plus Jakarta Sans dipilih karena memiliki tampilan modern dan keterbacaan tinggi
// untuk antarmuka dashboard; semua varian weight dimuat agar konsisten di seluruh halaman.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

export const metadata = {
  title: "SmartBK Admin",
  icons: {
    icon: "/second-logo.png",
    shortcut: "/second-logo.png",
    apple: "/second-logo.png",
  },
};

/**
 * Layout akar aplikasi Next.js App Router.
 * Menyuntikkan font global dan tag <html lang="id"> agar pembaca layar
 * dan browser tahu konten berbahasa Indonesia.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className={jakarta.className}>{children}</body>
    </html>
  );
}