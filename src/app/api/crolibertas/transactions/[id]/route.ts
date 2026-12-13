import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  deleteCrolibertasTransaction,
  getSessionFromRequest,
} from "@/lib/db";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    if (!hasPermission(session, "canManageCrolibertas")) {
      return forbiddenResponse(
        "Nemate ovlasti za brisanje Crolibertas transakcija."
      );
    }

    const { id } = await context.params;
    const deleted = deleteCrolibertasTransaction(
      Number(id),
      session.activeCompanyId
    );
    if (!deleted) {
      return NextResponse.json(
        { error: "Transakcija nije pronađena." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/crolibertas/transactions/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri brisanju Crolibertas transakcije." },
      { status: 500 }
    );
  }
}
