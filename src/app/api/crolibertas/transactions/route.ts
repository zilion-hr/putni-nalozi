import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  createCrolibertasTransaction,
  getSessionFromRequest,
  listCrolibertasTransactions,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    return NextResponse.json(
      listCrolibertasTransactions(session.activeCompanyId)
    );
  } catch (err) {
    console.error("GET /api/crolibertas/transactions error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju Crolibertas transakcija." },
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
        "Nemate ovlasti za evidentiranje Crolibertas transakcija i nadoplata."
      );
    }

    const body = await request.json();
    if (body.amount_eur === undefined || body.amount_eur === null) {
      return NextResponse.json(
        { error: "Iznos transakcije (EUR) je obavezan." },
        { status: 400 }
      );
    }

    if (
      body.syncToTravelOrderExpense &&
      body.travel_order_id &&
      !hasPermission(session, "canManageTravelOrders")
    ) {
      return forbiddenResponse(
        "Nemate ovlasti za dodavanje troškova u putne naloge."
      );
    }

    const created = createCrolibertasTransaction(
      {
        tx_type: body.tx_type || "PROLAZ",
        tx_date: body.tx_date,
        account_id: body.account_id ? Number(body.account_id) : null,
        enrollment_id: body.enrollment_id ? Number(body.enrollment_id) : null,
        enc_device_id: body.enc_device_id ? Number(body.enc_device_id) : null,
        vehicle_id: body.vehicle_id ? Number(body.vehicle_id) : null,
        travel_order_id: body.travel_order_id
          ? Number(body.travel_order_id)
          : null,
        license_plate: body.license_plate,
        operator: body.operator,
        highway: body.highway,
        entry_point: body.entry_point,
        exit_point: body.exit_point,
        distance_km: body.distance_km,
        vehicle_category: body.vehicle_category,
        detection_method: body.detection_method,
        payment_channel: body.payment_channel,
        gross_amount_eur: body.gross_amount_eur,
        discount_pct: body.discount_pct,
        amount_eur: Number(body.amount_eur),
        reference_number: body.reference_number,
        description: body.description,
        syncToTravelOrderExpense: Boolean(body.syncToTravelOrderExpense),
      },
      session.activeCompanyId
    );
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("POST /api/crolibertas/transactions error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri spremanju Crolibertas transakcije.",
      },
      { status: 400 }
    );
  }
}
