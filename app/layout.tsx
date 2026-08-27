import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Andrew Heldy",
  description: "Andrew Heldy's personal site.",
};

// NOTE: /games is deliberately not linked here. It's a hidden page —
// reachable by direct URL, excluded from robots via app/robots.ts and
// its own noindex meta, but never surfaced in navigation.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <nav className="site-nav">
            <a className="brand" href="/">
              Andrew Heldy
            </a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
