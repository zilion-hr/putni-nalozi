import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  deleteCrolibertasEnrollment,
  getCrolibertasEnrollmentById,
  getSessionFromRequest,
  updateCrolibertasEnrollment,
} from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    const { id } = await context.params;
    const enrollment = getCrolibertasEnrollmentById(
      Number(id),
      session.activeCompanyId
    );
    if (!enrollment) {
      return NextResponse.json(
        { error: "ESNC prijava vozila nije pronađena." },
        { status: 404 }
      );
    }
    return NextResponse.json(enrollment);
  } catch (err) {
    console.error("GET /api/crolibertas/enrollments/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju ESNC prijave." },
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
        "Nemate ovlasti za uređivanje ESNC prijava vozila."
      );
    }

    const { id } = await context.params;
    const targetId = Number(id);
    const existing = getCrolibertasEnrollmentById(
      targetId,
      session.activeCompanyId
    );
    if (!existing) {
      return NextResponse.json(
        { error: "ESNC prijava vozila nije pronađena." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const updated = updateCrolibertasEnrollment(
      targetId,
      {
        vehicle_id: body.vehicle_id,
        license_plate: body.license_plate,
        plate_country: body.plate_country,
        vehicle_category: body.vehicle_category,
        emission_class: body.emission_class,
        max_weight_kg: body.max_weight_kg,
        billing_mode: body.billing_mode,
        enc_device_id: body.enc_device_id,
        account_id: body.account_id,
        esnc_status: body.esnc_status,
        enrolled_at: body.enrolled_at,
        valid_until: body.valid_until,
        docs_verified: body.docs_verified,
        notes: body.notes,
      },
      session.activeCompanyId
    );
    if (!updated) {
      return NextResponse.json(
        { error: "ESNC prijava vozila nije pronađena." },
        { status: 404 }
      );
    }
    return NextResponse.json(updated);
  } catch (err) {
    console.error("PUT/PATCH /api/crolibertas/enrollments/[id] error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri ažuriranju ESNC prijave vozila.",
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
        "Nemate ovlasti za brisanje ESNC prijava vozila."
      );
    }

    const { id } = await context.params;
    const deleted = deleteCrolibertasEnrollment(
      Number(id),
      session.activeCompanyId
    );
    if (!deleted) {
      return NextResponse.json(
        { error: "ESNC prijava vozila nije pronađena." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/crolibertas/enrollments/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri brisanju ESNC prijave." },
      { status: 500 }
    );
  }
}
