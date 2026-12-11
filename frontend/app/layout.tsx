import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-ui", subsets: ["latin"] });

export const metadata: Metadata = {
  icons: { icon: "/praetor-mark.png" },
  title: "Praetor — Trade the World",
  description: "Long or short coffee, wheat, gold, oil and indices with a stablecoin on Cardano.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
