/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Context } from "hono";

/**
 * Public landing page for the desktop GitHub account-linking flow.
 *
 * The desktop app opens the better-auth authorization URL in an external
 * browser and cannot receive a `file://` callback. Better Auth redirects here
 * instead; the page only confirms completion and never reads a session or
 * displays account data.
 */
export function githubLinkCallback(c: Context) {
  return c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>GitHub account linked</title>
    <style>
      :root { color-scheme: light dark; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: Canvas;
        color: CanvasText;
      }
      main { max-width: 32rem; padding: 2rem; text-align: center; }
      h1 { font-size: 1.25rem; margin: 0 0 0.75rem; }
      p { margin: 0; opacity: 0.75; line-height: 1.5; }
    </style>
  </head>
  <body>
    <main>
      <h1>GitHub account linked</h1>
      <p>You can close this tab and return to AionUi. The GitHub integration card will refresh automatically.</p>
    </main>
  </body>
</html>`);
}
