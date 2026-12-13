import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  deleteCrolibertasAccount,
  getCrolibertasAccountById,
  getSessionFromRequest,
  updateCrolibertasAccount,
} from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    const { id } = await context.params;
    const account = getCrolibertasAccountById(
      Number(id),
      session.activeCompanyId
    );
    if (!account) {
      return NextResponse.json(
        { error: "Crolibertas račun nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json(account);
  } catch (err) {
    console.error("GET /api/crolibertas/accounts/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju Crolibertas računa." },
      { status: 500 }
    );
  }
}

async function handleUpdate(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    if (!hasPermission(session, "canManageCrolibertas")) {
      return forbiddenResponse(
        "Nemate ovlasti za uređivanje Crolibertas (ESNC) računa."
      );
    }

    const { id } = await context.params;
    const targetId = Number(id);
    const existing = getCrolibertasAccountById(
      targetId,
      session.activeCompanyId
    );
    if (!existing) {
      return NextResponse.json(
        { error: "Crolibertas račun nije pronađen." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const updated = updateCrolibertasAccount(
      targetId,
      {
        name: body.name,
        account_number: body.account_number,
        operator: body.operator,
        payment_model: body.payment_model,
        balance_eur: body.balance_eur,
        low_balance_threshold_eur: body.low_balance_threshold_eur,
        card_brand: body.card_brand,
        card_last4: body.card_last4,
        card_expiry: body.card_expiry,
        discount_pct: body.discount_pct,
        auto_topup_enabled: body.auto_topup_enabled,
        auto_topup_amount_eur: body.auto_topup_amount_eur,
        status: body.status,
        notes: body.notes,
      },
      session.activeCompanyId
    );
    if (!updated) {
      return NextResponse.json(
        { error: "Crolibertas račun nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json(updated);
  } catch (err) {
    console.error("PUT/PATCH /api/crolibertas/accounts/[id] error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri ažuriranju Crolibertas računa.",
      },
      { status: 400 }
    );
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(request, context);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(request, context);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    if (!hasPermission(session, "canManageCrolibertas")) {
      return forbiddenResponse(
        "Nemate ovlasti za brisanje Crolibertas (ESNC) računa."
      );
    }

    const { id } = await context.params;
    const deleted = deleteCrolibertasAccount(
      Number(id),
      session.activeCompanyId
    );
    if (!deleted) {
      return NextResponse.json(
        { error: "Crolibertas račun nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/crolibertas/accounts/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri brisanju Crolibertas računa." },
      { status: 500 }
    );
  }
}
