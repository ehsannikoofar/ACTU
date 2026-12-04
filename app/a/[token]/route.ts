import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { consumeAvatarLink } from "@/lib/avatar/store";

// Agent 3 entry link from the (simulated) MyChart message. Single-use: the token is exchanged for an
// httpOnly session cookie and the browser is redirected so the token does not stay in the address bar.
export async function GET(req: Request, ctx: RouteContext<"/a/[token]">) {
  const { token } = await ctx.params;
  const res = await consumeAvatarLink(token);
  const url = new URL(req.url);
  if (!res.ok) {
    audit({ actor: { kind: "system" }, action: "avatar.link_rejected", detail: { reason: res.reason } });
    return NextResponse.redirect(new URL(`/assistant/link?reason=${res.reason === "invalid" ? "unknown" : res.reason}`, url), 303);
  }
  audit({ actor: { kind: "patient", enrollmentId: res.record.enrollmentId }, action: "avatar.link_opened", enrollmentId: res.record.enrollmentId });
  // ?full=1 (presenter view): open Maya full screen. No other parameter is passed on.
  return NextResponse.redirect(new URL(url.searchParams.get("full") === "1" ? "/assistant?full=1" : "/assistant", url), 303);
}
