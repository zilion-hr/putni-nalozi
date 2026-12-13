import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  createCrolibertasAccount,
  getSessionFromRequest,
  listCrolibertasAccounts,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    return NextResponse.json(listCrolibertasAccounts(session.activeCompanyId));
  } catch (err) {
    console.error("GET /api/crolibertas/accounts error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju Crolibertas računa." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    if (!hasPermission(session, "canManageCrolibertas")) {
      return forbiddenResponse(
        "Nemate ovlasti za upravljanje Crolibertas (ESNC) računima."
      );
    }

    const body = await request.json();
    if (!body.name || !String(body.name).trim()) {
      return NextResponse.json(
        { error: "Naziv Crolibertas računa je obavezan." },
        { status: 400 }
      );
    }

    const created = createCrolibertasAccount(
      {
        name: String(body.name).trim(),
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
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("POST /api/crolibertas/accounts error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri kreiranju Crolibertas računa.",
      },
      { status: 400 }
    );
  }
}
