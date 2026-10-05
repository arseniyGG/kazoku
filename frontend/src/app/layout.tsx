import type { Metadata } from "next";
import { Shippori_Mincho } from "next/font/google";
import "./globals.css";

const shipporiMincho = Shippori_Mincho({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-shippori-mincho",
});

export const metadata: Metadata = {
  title: "Kazoku — Семейное древо",
  description: "Интерактивный сервис для построения генеалогического древа",
  icons: {
    icon: "/icons/kazoku.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body className={shipporiMincho.variable}>{children}</body>
    </html>
  );
}