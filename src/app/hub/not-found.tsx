import Link from "next/link";

// One 404 for every hub address that isn't showing: never published, taken
// down, hidden, suspended or never existed. It says nothing about which.
export default function HubNotFound() {
  return (
    <main
      id="main"
      className="hub-theme-porcelain grid min-h-dvh place-items-center px-5 text-(--hub-ink)"
    >
      <div className="max-w-md text-center">
        <h1 className="text-display-lg">This page isn’t here</h1>
        <p className="mt-4 text-lg text-(--hub-muted)">
          The link may be mistyped, or the page may have been taken down.
        </p>
        <Link href="/" className="link mt-8 inline-block text-lg">
          Get your own page on Pitchype
        </Link>
      </div>
    </main>
  );
}
