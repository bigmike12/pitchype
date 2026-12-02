// The plain page a broken short link answers with: a campaign's tracked link
// (/r/<code>) or a hub link (pitchype.me/l/<id>). No app shell, so it stays
// tiny and never cached.

const NOT_FOUND_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link not found · Pitchype</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; color: #18181b">
<h1 style="font-size: 1.25rem">This link couldn’t be opened</h1>
<p>It may be mistyped, or it may have been removed. If you followed it from a post, try again in a minute.</p>
</body></html>`;

export function linkNotFoundResponse(): Response {
  return new Response(NOT_FOUND_PAGE, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
