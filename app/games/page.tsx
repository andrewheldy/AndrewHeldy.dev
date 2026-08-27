import type { Metadata } from "next";

// Hidden page: reachable only by direct URL. Not linked from any nav, not
// in the sitemap, and excluded from robots (see app/robots.ts) in addition
// to this page-level noindex meta.
export const metadata: Metadata = {
  title: "Games — Andrew Heldy",
  robots: { index: false, follow: false },
};

export default function GamesPage() {
  return (
    <div>
      <h1>Pelagos</h1>
      <p className="lede">
        A small procedurally-generated sailing game. Sail with arrow keys or WASD.
      </p>
      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <iframe
          src="/games/pelagos/index.html"
          title="Pelagos"
          width="100%"
          height="900"
          style={{ display: "block", border: 0 }}
        />
      </div>
    </div>
  );
}
