
import type { IncomingMessage, ServerResponse } from "node:http";
import { claimGuardOpenApi } from "./openapi.js";

const swaggerHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ClaimGuard API Documentation</title>
  <link rel="stylesheet"
    href="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui.css" />
  <style>
    body { margin: 0; background: #fafafa; }
    .topbar { display: none; }
    .page-heading {
      padding: 22px 28px;
      background: #101827;
      color: white;
      font-family: Arial, sans-serif;
    }
    .page-heading h1 { margin: 0 0 6px; font-size: 23px; }
    .page-heading p { margin: 0; color: #cbd5e1; }
  </style>
</head>
<body>
  <header class="page-heading">
    <h1>ClaimGuard API</h1>
    <p>Explore the ClaimGuard Stellar safety-analysis API.</p>
  </header>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: "/openapi.json",
        dom_id: "#swagger-ui",
        deepLinking: true,
        displayRequestDuration: true,
        tryItOutEnabled: false,
        presets: [SwaggerUIBundle.presets.apis],
        layout: "BaseLayout"
      });
    };
  </script>
</body>
</html>`;

function setSecurityHeaders(response: ServerResponse): void {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cache-Control", "no-store");
}

export function handleOpenApiRequest(
  request: IncomingMessage,
  response: ServerResponse,
): boolean {
  const method = request.method ?? "GET";
  const pathname = new URL(
    request.url ?? "/",
    "http://127.0.0.1",
  ).pathname;

  if (method !== "GET" && method !== "HEAD") {
    return false;
  }

  if (pathname === "/openapi.json") {
    setSecurityHeaders(response);
    response.statusCode = 200;
    response.setHeader("Content-Type", "application/json; charset=utf-8");

    if (method === "HEAD") {
      response.end();
    } else {
      response.end(JSON.stringify(claimGuardOpenApi, null, 2));
    }

    return true;
  }

  if (pathname === "/docs") {
    setSecurityHeaders(response);
    response.statusCode = 200;
    response.setHeader("Content-Type", "text/html; charset=utf-8");

    if (method === "HEAD") {
      response.end();
    } else {
      response.end(swaggerHtml);
    }

    return true;
  }

  return false;
}
