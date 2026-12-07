import { NextResponse } from "next/server";

// Reachability check for the public URL Tavus uses to call our LLM endpoint (no data, no secrets).
// The video start route calls this through PUBLIC_BASE_URL before creating a Tavus conversation, so a
// tunnel that is down is caught before the call starts instead of Tavus ending the call mid-way
// ("llm_unable_to_reach_base_url" in the Tavus records, V3.1 item 3).
export function GET() {
  return NextResponse.json({ ok: true });
}
