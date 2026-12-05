
import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { handleOpenApiRequest } from "./openapi-http.js";
import { claimGuardOpenApi } from "./openapi.js";

const servers: Server[] = [];

async function startTestServer(): Promise<string> {
  const server = createServer((request, response) => {
    if (handleOpenApiRequest(request, response)) {
      return;
    }

    response.statusCode = 404;
    response.end("Not found");
  });

  servers.push(server);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address.");
  }

  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        }),
    ),
  );
});

describe("OpenAPI HTTP routes", () => {
  it("serves the OpenAPI document as JSON", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/openapi.json`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );

    const body = await response.json();

    expect(body).toEqual(claimGuardOpenApi);
    expect(body.openapi).toBe("3.1.0");
  });

  it("serves the Swagger UI documentation page", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/docs`);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(body).toContain("ClaimGuard API");
    expect(body).toContain("swagger-ui");
    expect(body).toContain("/openapi.json");
  });

  it("returns the security headers for the OpenAPI document", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/openapi.json`);

    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("supports HEAD requests without returning a response body", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/openapi.json`, {
      method: "HEAD",
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });

  it("does not intercept unrelated routes", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/not-a-route`);

    expect(response.status).toBe(404);
  });

  it("does not intercept unsupported HTTP methods", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/docs`, {
      method: "POST",
    });

    expect(response.status).toBe(404);
  });
});
