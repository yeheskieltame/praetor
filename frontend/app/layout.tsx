import type { Metadata } from "next";
import { Archivo, Cinzel } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ variable: "--font-ui", subsets: ["latin"], axes: ["wdth"] });
const cinzel = Cinzel({ variable: "--font-inscription", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  title: "Praetor Markets",
  description: "Long or short coffee, wheat, gold, oil and indices with a stablecoin on Cardano.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${cinzel.variable}`}>
      <body>{children}</body>
    </html>
  );
}
