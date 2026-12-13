import { NextResponse } from "next/server";
import { unauthorizedResponse } from "@/lib/auth";
import { getCrolibertasBundle, getSessionFromRequest } from "@/lib/db";

export async function GET(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    return NextResponse.json(getCrolibertasBundle(session.activeCompanyId));
  } catch (err) {
    console.error("GET /api/crolibertas error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju Crolibertas podataka." },
      { status: 500 }
    );
  }
}
