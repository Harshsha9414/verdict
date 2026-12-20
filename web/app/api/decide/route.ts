import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PROXY_URL = "http://127.0.0.1:8080";

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

function proxyBaseUrl() {
  const configured = process.env.PROXY_URL;
  if (!configured && process.env.NODE_ENV === "production") {
    // Falling back to localhost in production fails every request with a 502
    // that looks like an outage. Say what is actually wrong instead.
    throw new Error("PROXY_URL is not set; the decisions proxy address is unknown.");
  }
  return (configured || DEFAULT_PROXY_URL).replace(/\/+$/, "");
}

/**
 * A form post from another site can reach this route even though the response
 * is unreadable to it, and every one of those costs the owner a Gemini request.
 * Only accept same-origin callers.
 */
function crossSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return true;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/**
 * Same-origin forwarder. The browser only ever talks to this Next.js app; the
 * multipart request is streamed to the Go proxy over the private network,
 * which holds the API key and talks to Google. No body is kept here.
 */
export async function POST(request: Request) {
  if (crossSite(request)) {
    return fail(403, "forbidden_origin", "Cross-site requests are not accepted.");
  }

  const contentType = request.headers.get("content-type");
  if (!contentType) {
    return fail(400, "bad_request", "Content-Type is required.");
  }

  let base: string;
  try {
    base = proxyBaseUrl();
  } catch (error) {
    return fail(500, "misconfigured", error instanceof Error ? error.message : "The proxy address is not configured.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${base}/api/decide`, {
      method: "POST",
      headers: { "content-type": contentType },
      body: request.body,
      // @ts-expect-error duplex is required by undici when streaming a request body
      duplex: "half",
      signal: request.signal,
    });
  } catch {
    return fail(502, "upstream_error", "The decisions proxy could not be reached. Nothing was uploaded.");
  }

  const headers = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/json",
    "cache-control": "no-store",
  });
  const retryAfter = upstream.headers.get("retry-after");
  if (retryAfter) headers.set("retry-after", retryAfter);
  const requestId = upstream.headers.get("x-request-id");
  if (requestId) headers.set("x-request-id", requestId);

  return new Response(upstream.body, { status: upstream.status, headers });
}
