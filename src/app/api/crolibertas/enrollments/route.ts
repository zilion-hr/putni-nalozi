import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  createCrolibertasEnrollment,
  getSessionFromRequest,
  listCrolibertasEnrollments,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    return NextResponse.json(
      listCrolibertasEnrollments(session.activeCompanyId)
    );
  } catch (err) {
    console.error("GET /api/crolibertas/enrollments error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju ESNC prijava vozila." },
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
        "Nemate ovlasti za upravljanje ESNC prijavama vozila."
      );
    }

    const body = await request.json();
    if (!body.license_plate && !body.vehicle_id) {
      return NextResponse.json(
        { error: "Registarska oznaka ili odabir vozila su obavezni." },
        { status: 400 }
      );
    }

    const created = createCrolibertasEnrollment(
      {
        vehicle_id: body.vehicle_id ? Number(body.vehicle_id) : null,
        license_plate: String(body.license_plate || "").trim(),
        plate_country: body.plate_country,
        vehicle_category: body.vehicle_category,
        emission_class: body.emission_class,
        max_weight_kg: body.max_weight_kg,
        billing_mode: body.billing_mode,
        enc_device_id: body.enc_device_id ? Number(body.enc_device_id) : null,
        account_id: body.account_id ? Number(body.account_id) : null,
        esnc_status: body.esnc_status,
        enrolled_at: body.enrolled_at,
        valid_until: body.valid_until,
        docs_verified: body.docs_verified,
        notes: body.notes,
      },
      session.activeCompanyId
    );
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("POST /api/crolibertas/enrollments error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri spremanju ESNC prijave vozila.",
      },
      { status: 400 }
    );
  }
}
