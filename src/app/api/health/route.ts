import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({ ok: true, service: "cadence", version: "1.0.0" });
}
