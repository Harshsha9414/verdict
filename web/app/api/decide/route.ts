import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PROXY_URL = "http://127.0.0.1:8080";

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

function proxyBaseUrl() {
  return (process.env.PROXY_URL || DEFAULT_PROXY_URL).replace(/\/+$/, "");
}

/**
 * Same-origin forwarder. The browser only ever talks to this Next.js app; the
 * multipart request is streamed to the Go proxy over the private network,
 * which holds the API key and talks to Google. No body is kept here.
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type");
  if (!contentType) {
    return fail(400, "bad_request", "Content-Type is required.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${proxyBaseUrl()}/api/decide`, {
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
