import type { Metadata } from "next";
import { Bricolage_Grotesque, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});

const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Steady: calm, guarded savings and investing",
  description:
    "An AI agent puts your savings to work across Hyperliquid and Robinhood Chain, inside hard limits enforced in code. It proposes, you approve, and every move is explained.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${bricolage.variable} ${hanken.variable}`}>
      <body className="bg-midnight font-sans text-starlight antialiased">
        {children}
      </body>
    </html>
  );
}