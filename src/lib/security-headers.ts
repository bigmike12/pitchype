// Response headers for every page (next.config.ts). The main job is stopping
// another site from framing ours: a page drawn invisibly over a decoy could
// make someone press Pay, Accept or Approve payout without seeing it.
//
// Deliberately not here yet:
// - script-src / default-src: Google Tag Manager and Dojah's widget load
//   scripts, so a policy needs nonces and testing in report-only first.
// - form-action: browsers also apply it to redirects after a form, which
//   could break sending a payer to Paystack.
// - Permissions-Policy: Dojah's selfie widget runs on our own page and needs
//   the camera (and may ask for location).

type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

const TWO_YEARS_IN_SECONDS = 63072000;

export function securityHeaderRules(): HeaderRule[] {
  return [
    {
      source: "/:path*",
      headers: [
        // Older browsers read this one, current ones the CSP directive below.
        { key: "X-Frame-Options", value: "DENY" },
        {
          key: "Content-Security-Policy",
          value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
        },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // This host only: nothing is known about other subdomains, and
        // preload can't be undone quickly.
        {
          key: "Strict-Transport-Security",
          value: `max-age=${TWO_YEARS_IN_SECONDS}`,
        },
      ],
    },
  ];
}
