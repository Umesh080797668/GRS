import type { Metadata } from "next";
// Fonts are served from our own origin so visitor IPs are not sent to Google.
import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/noto-sans-sinhala/400.css";
import "@fontsource/noto-sans-sinhala/500.css";
import "@fontsource/noto-sans-sinhala/600.css";
import "@fontsource/noto-sans-sinhala/700.css";
import "@fontsource/noto-sans-tamil/400.css";
import "@fontsource/noto-sans-tamil/500.css";
import "@fontsource/noto-sans-tamil/600.css";
import "@fontsource/noto-sans-tamil/700.css";
import "../styles/globals.css";
import { LanguageProvider } from "../context/LanguageContext";
import { AuthProvider } from "../context/AuthContext";
import ClientRoot from "../components/ClientRoot";

export const metadata: Metadata = {
  title: "GRS Web Dashboard — Door-to-Door Skills Campaign 2026",
  description:
    "National and district field campaign monitoring, enumeration management, and progress reporting dashboard for the Democratic Socialist Republic of Sri Lanka.",
};

const isProd = process.env.NODE_ENV === "production";
const apiOrigin =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  (isProd ? "http://localhost:3000" : "http://localhost:3000");

// In development, Next.js HMR requires 'unsafe-inline' and 'unsafe-eval'.
// In production, postbuild generation computes sha256 hashes for all static scripts,
// strictly disallowing 'unsafe-inline' and 'unsafe-eval', and restricting connect-src to the exact API origin.
const scriptSrc = isProd ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'";
const cspPolicy = `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${apiOrigin}; font-src 'self' data:; object-src 'none';`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/favicon.png" />
        <meta httpEquiv="Content-Security-Policy" content={cspPolicy} />
      </head>
      <body>
        <LanguageProvider>
          <AuthProvider>
            <ClientRoot>{children}</ClientRoot>
          </AuthProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
