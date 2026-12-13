import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  hasPermission,
  unauthorizedResponse,
} from "@/lib/auth";
import {
  createCrolibertasEncDevice,
  getSessionFromRequest,
  listCrolibertasEncDevices,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) return unauthorizedResponse();

    return NextResponse.json(
      listCrolibertasEncDevices(session.activeCompanyId)
    );
  } catch (err) {
    console.error("GET /api/crolibertas/enc error:", err);
    return NextResponse.json(
      { error: "Greška pri dohvaćanju ENC uređaja." },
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
        "Nemate ovlasti za upravljanje ENC uređajima."
      );
    }

    const body = await request.json();
    if (!body.serial_number || !String(body.serial_number).trim()) {
      return NextResponse.json(
        { error: "Serijski broj ENC uređaja je obavezan." },
        { status: 400 }
      );
    }

    const created = createCrolibertasEncDevice(
      {
        serial_number: String(body.serial_number).trim(),
        barcode: body.barcode,
        device_type: body.device_type,
        vehicle_category: body.vehicle_category,
        emission_class: body.emission_class,
        account_id: body.account_id ? Number(body.account_id) : null,
        vehicle_id: body.vehicle_id ? Number(body.vehicle_id) : null,
        bound_license_plate: body.bound_license_plate,
        plate_country: body.plate_country,
        windshield_mounted: body.windshield_mounted,
        esnc_migrated: body.esnc_migrated,
        status: body.status,
        notes: body.notes,
      },
      session.activeCompanyId
    );
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("POST /api/crolibertas/enc error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Greška pri dodavanju ENC uređaja.",
      },
      { status: 400 }
    );
  }
}
