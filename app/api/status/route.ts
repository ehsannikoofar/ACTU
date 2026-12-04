import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { getSession, validToken } from "@/lib/session";
import { serviceStatus } from "@/lib/status";

// Presenter dashboard: live status of Epic, Claude, Tavus and Arca (no secrets or patient data returned).
export async function GET(req: Request) {
  const session = await getSession();
  const signedIn = config.dataSource === "offline" || validToken(session?.clinician);
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  return NextResponse.json({ services: await serviceStatus({ clinicianSignedIn: signedIn, force }), at: new Date().toISOString() });
}
