import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  deleteCrolibertasEncDevice,
  getCrolibertasEncDeviceById,
  getSessionFromRequest,
  updateCrolibertasEncDevice,
} from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    const { id } = await context.params;
    const device = getCrolibertasEncDeviceById(
      Number(id),
      session.activeCompanyId
    );
    if (!device) {
      return NextResponse.json(
        { error: "ENC uređaj nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json(device);
  } catch (err) {
    console.error("GET /api/crolibertas/enc/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju ENC uređaja." },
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
        "Nemate ovlasti za uređivanje ENC uređaja."
      );
    }

    const { id } = await context.params;
    const targetId = Number(id);
    const existing = getCrolibertasEncDeviceById(
      targetId,
      session.activeCompanyId
    );
    if (!existing) {
      return NextResponse.json(
        { error: "ENC uređaj nije pronađen." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const updated = updateCrolibertasEncDevice(
      targetId,
      {
        serial_number: body.serial_number,
        barcode: body.barcode,
        device_type: body.device_type,
        vehicle_category: body.vehicle_category,
        emission_class: body.emission_class,
        account_id: body.account_id,
        vehicle_id: body.vehicle_id,
        bound_license_plate: body.bound_license_plate,
        plate_country: body.plate_country,
        windshield_mounted: body.windshield_mounted,
        esnc_migrated: body.esnc_migrated,
        status: body.status,
        notes: body.notes,
      },
      session.activeCompanyId
    );
    if (!updated) {
      return NextResponse.json(
        { error: "ENC uređaj nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json(updated);
  } catch (err) {
    console.error("PUT/PATCH /api/crolibertas/enc/[id] error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri ažuriranju ENC uređaja.",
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
        "Nemate ovlasti za brisanje ENC uređaja."
      );
    }

    const { id } = await context.params;
    const deleted = deleteCrolibertasEncDevice(
      Number(id),
      session.activeCompanyId
    );
    if (!deleted) {
      return NextResponse.json(
        { error: "ENC uređaj nije pronađen." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/crolibertas/enc/[id] error:", err);
    return NextResponse.json(
      { error: "Greška pri brisanju ENC uređaja." },
      { status: 500 }
    );
  }
}
