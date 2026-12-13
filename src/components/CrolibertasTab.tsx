"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calculator,
  Car,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Edit3,
  FileSpreadsheet,
  Info,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { computeOptimalRoute, CROATIAN_CITIES } from "@/lib/croatian-routes";
import { formatDateHr, formatEur, round2 } from "@/lib/croatian-rules";
import {
  ACCOUNT_STATUS_LABELS,
  BILLING_MODE_LABELS,
  calculateCrolibertasToll,
  CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT,
  CROLIBERTAS_LAUNCH_DATE,
  CROLIBERTAS_ROUTE_PRESETS,
  CROLIBERTAS_STATUTORY_PENALTY_EUR,
  DETECTION_METHOD_LABELS,
  DEVICE_STATUS_LABELS,
  DEVICE_TYPE_LABELS,
  EMISSION_CLASS_META,
  ENROLLMENT_STATUS_LABELS,
  evaluateFleetCompliance,
  exportCrolibertasTransactionsToCsv,
  formatHub3Reference,
  getCardExpiryStatus,
  HAC_TOPUP_IBAN,
  HAC_TOPUP_RECIPIENT,
  inferOperatorFromHighways,
  isHeavyCategory,
  LANE_STATUS_LABELS,
  normalizeLicensePlate,
  OPERATOR_LABELS,
  PAYMENT_MODEL_LABELS,
  TOPUP_CHANNEL_LABELS,
  TX_TYPE_LABELS,
  validateEncSerial,
  validateLicensePlate,
  VEHICLE_CATEGORY_META,
} from "@/lib/crolibertas";
import { apiFetch } from "@/lib/demo-seed";
import { formatIsoMonthNumericHr, formatTodayIsoLocal } from "@/lib/hr-date";
import { HrDateInput, HrMonthInput } from "./HrDatePickers";
import type {
  CrolibertasAccount,
  CrolibertasAccountStatus,
  CrolibertasBillingMode,
  CrolibertasDataBundle,
  CrolibertasDeviceStatus,
  CrolibertasDeviceType,
  CrolibertasEmissionClass,
  CrolibertasEncDevice,
  CrolibertasEnrollment,
  CrolibertasEnrollmentStatus,
  CrolibertasOperator,
  CrolibertasPaymentChannel,
  CrolibertasPaymentModel,
  CrolibertasTxType,
  CrolibertasVehicleCategory,
  CrolibertasVehicleCompliance,
  TravelOrder,
  Vehicle,
} from "@/lib/types";

type SubTab = "OVERVIEW" | "ENROLLMENTS" | "ENC" | "ACCOUNTS" | "PASSAGES";

interface CrolibertasTabProps {
  data: CrolibertasDataBundle;
  vehicles: Vehicle[];
  orders: TravelOrder[];
  canManageCrolibertas: boolean;
  canManageTravelOrders: boolean;
  onRefresh: () => Promise<void>;
}

const LANE_BADGE_CLASS: Record<string, string> = {
  ZELENA_TRAKA: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ZUTA_TRAKA: "bg-amber-50 text-amber-800 border-amber-200",
  ZABRANJEN_ULAZ: "bg-red-50 text-red-700 border-red-200",
};

const TX_BADGE_CLASS: Record<CrolibertasTxType, string> = {
  NADOPLATA: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PROLAZ: "bg-sky-50 text-sky-700 border-sky-200",
  PENAL: "bg-red-50 text-red-700 border-red-200",
  KOREKCIJA: "bg-slate-100 text-slate-700 border-slate-200",
};

export default function CrolibertasTab({
  data,
  vehicles,
  orders,
  canManageCrolibertas,
  canManageTravelOrders,
  onRefresh,
}: CrolibertasTabProps) {
  const [subTab, setSubTab] = useState<SubTab>("OVERVIEW");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");

  const todayStr = formatTodayIsoLocal();

  const fleetSummary = useMemo(
    () => evaluateFleetCompliance(vehicles, data),
    [vehicles, data]
  );

  const daysUntilLaunch = useMemo(() => {
    const target = new Date(`${CROLIBERTAS_LAUNCH_DATE}T00:00:00Z`).getTime();
    const todayMidnight = new Date(`${todayStr}T00:00:00Z`).getTime();
    return Math.max(
      0,
      Math.ceil((target - todayMidnight) / (1000 * 60 * 60 * 24))
    );
  }, [todayStr]);

  const showMsg = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
  };

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  // --- ENROLLMENT FORM STATE ---
  const [editingEnrollmentId, setEditingEnrollmentId] = useState<number | null>(
    null
  );
  const [enrVehicleId, setEnrVehicleId] = useState<string>("");
  const [enrPlate, setEnrPlate] = useState<string>("");
  const [enrCountry, setEnrCountry] = useState<string>("HR");
  const [enrCategory, setEnrCategory] =
    useState<CrolibertasVehicleCategory>("I");
  const [enrEmission, setEnrEmission] =
    useState<CrolibertasEmissionClass>("EURO_VI");
  const [enrWeightKg, setEnrWeightKg] = useState<number>(2100);
  const [enrBillingMode, setEnrBillingMode] =
    useState<CrolibertasBillingMode>("ENC");
  const [enrEncId, setEnrEncId] = useState<string>("");
  const [enrAccountId, setEnrAccountId] = useState<string>(
    data.accounts[0] ? String(data.accounts[0].id) : ""
  );
  const [enrStatus, setEnrStatus] =
    useState<CrolibertasEnrollmentStatus>("UKLJUCENO");
  const [enrValidUntil, setEnrValidUntil] = useState<string>("");
  const [enrDocsVerified, setEnrDocsVerified] = useState<boolean>(true);
  const [enrNotes, setEnrNotes] = useState<string>("");
  const [savingEnr, setSavingEnr] = useState(false);

  const resetEnrollmentForm = () => {
    setEditingEnrollmentId(null);
    setEnrVehicleId("");
    setEnrPlate("");
    setEnrCountry("HR");
    setEnrCategory("I");
    setEnrEmission("EURO_VI");
    setEnrWeightKg(2100);
    setEnrBillingMode("ENC");
    setEnrEncId("");
    setEnrAccountId(data.accounts[0] ? String(data.accounts[0].id) : "");
    setEnrStatus("UKLJUCENO");
    setEnrValidUntil("");
    setEnrDocsVerified(true);
    setEnrNotes("");
  };

  const startEditEnrollment = (enr: CrolibertasEnrollment) => {
    setEditingEnrollmentId(enr.id);
    setEnrVehicleId(enr.vehicle_id != null ? String(enr.vehicle_id) : "");
    setEnrPlate(enr.license_plate);
    setEnrCountry(enr.plate_country || "HR");
    setEnrCategory(enr.vehicle_category);
    setEnrEmission(enr.emission_class);
    setEnrWeightKg(enr.max_weight_kg);
    setEnrBillingMode(enr.billing_mode);
    setEnrEncId(enr.enc_device_id != null ? String(enr.enc_device_id) : "");
    setEnrAccountId(enr.account_id != null ? String(enr.account_id) : "");
    setEnrStatus(enr.esnc_status);
    setEnrValidUntil(enr.valid_until || "");
    setEnrDocsVerified(enr.docs_verified === 1);
    setEnrNotes(enr.notes || "");
    setSubTab("ENROLLMENTS");
  };

  const startEnrollVehicle = (vehicle: Vehicle) => {
    resetEnrollmentForm();
    setEnrVehicleId(String(vehicle.id));
    setEnrPlate(vehicle.license_plate);
    const freeEnc = data.encDevices.find((d) => d.status === "SLOBODAN");
    if (freeEnc) {
      setEnrBillingMode("ENC");
      setEnrEncId(String(freeEnc.id));
      if (freeEnc.account_id) setEnrAccountId(String(freeEnc.account_id));
    } else {
      setEnrBillingMode("ALPR");
    }
    setSubTab("ENROLLMENTS");
  };

  const handleSaveEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrolibertas) return;

    const plateCheck = validateLicensePlate(enrPlate, enrCountry);
    if (!plateCheck.valid) {
      showMsg("error", plateCheck.reason || "Neispravna registarska oznaka.");
      return;
    }

    if (
      isHeavyCategory(enrCategory, enrWeightKg) &&
      enrBillingMode !== "ENC"
    ) {
      showMsg(
        "error",
        "Za vozila teža od 3,5 t (skupina III/IV) obvezan je ENC uređaj."
      );
      return;
    }

    setSavingEnr(true);
    try {
      const payload = {
        vehicle_id: enrVehicleId ? Number(enrVehicleId) : null,
        license_plate: plateCheck.normalized,
        plate_country: enrCountry.trim().toUpperCase() || "HR",
        vehicle_category: enrCategory,
        emission_class: enrEmission,
        max_weight_kg: Number(enrWeightKg) || 2100,
        billing_mode: enrBillingMode,
        enc_device_id:
          enrBillingMode === "ENC" && enrEncId ? Number(enrEncId) : null,
        account_id: enrAccountId ? Number(enrAccountId) : null,
        esnc_status: enrStatus,
        valid_until: enrValidUntil.trim(),
        docs_verified: enrDocsVerified ? 1 : 0,
        notes: enrNotes.trim(),
      };

      const url = editingEnrollmentId
        ? `/api/crolibertas/enrollments/${editingEnrollmentId}`
        : "/api/crolibertas/enrollments";
      const method = editingEnrollmentId ? "PUT" : "POST";

      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const resData = await res.json();
      if (!res.ok) {
        showMsg(
          "error",
          resData.error || "Greška pri spremanju ESNC prijave vozila."
        );
        return;
      }

      showMsg(
        "success",
        editingEnrollmentId
          ? `ESNC prijava za ${plateCheck.normalized} je ažurirana.`
          : `Vozilo ${plateCheck.normalized} je uključeno u Crolibertas ESNC.`
      );
      resetEnrollmentForm();
      await onRefresh();
    } finally {
      setSavingEnr(false);
    }
  };

  const handleDeleteEnrollment = async (enr: CrolibertasEnrollment) => {
    if (!canManageCrolibertas) return;
    if (
      !confirm(
        `Obrisati ESNC prijavu za tablicu ${enr.license_plate}?`
      )
    ) {
      return;
    }
    const res = await apiFetch(`/api/crolibertas/enrollments/${enr.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showMsg("success", `Prijava za ${enr.license_plate} je uklonjena.`);
      await onRefresh();
    }
  };

  // --- ENC DEVICE FORM STATE ---
  const [editingEncId, setEditingEncId] = useState<number | null>(null);
  const [encSerial, setEncSerial] = useState("");
  const [encBarcode, setEncBarcode] = useState("");
  const [encType, setEncType] =
    useState<CrolibertasDeviceType>("CROLIBERTAS_OBU");
  const [encCategory, setEncCategory] =
    useState<CrolibertasVehicleCategory>("I");
  const [encEmission, setEncEmission] =
    useState<CrolibertasEmissionClass>("EURO_VI");
  const [encAccountId, setEncAccountId] = useState<string>(
    data.accounts[0] ? String(data.accounts[0].id) : ""
  );
  const [encVehicleId, setEncVehicleId] = useState<string>("");
  const [encBoundPlate, setEncBoundPlate] = useState<string>("");
  const [encStatus, setEncStatus] =
    useState<CrolibertasDeviceStatus>("SLOBODAN");
  const [encMounted, setEncMounted] = useState<boolean>(true);
  const [encMigrated, setEncMigrated] = useState<boolean>(true);
  const [encNotes, setEncNotes] = useState<string>("");
  const [savingEnc, setSavingEnc] = useState(false);

  const resetEncForm = () => {
    setEditingEncId(null);
    setEncSerial("");
    setEncBarcode("");
    setEncType("CROLIBERTAS_OBU");
    setEncCategory("I");
    setEncEmission("EURO_VI");
    setEncAccountId(data.accounts[0] ? String(data.accounts[0].id) : "");
    setEncVehicleId("");
    setEncBoundPlate("");
    setEncStatus("SLOBODAN");
    setEncMounted(true);
    setEncMigrated(true);
    setEncNotes("");
  };

  const startEditEnc = (dev: CrolibertasEncDevice) => {
    setEditingEncId(dev.id);
    setEncSerial(dev.serial_number);
    setEncBarcode(dev.barcode || "");
    setEncType(dev.device_type);
    setEncCategory(dev.vehicle_category);
    setEncEmission(dev.emission_class);
    setEncAccountId(dev.account_id != null ? String(dev.account_id) : "");
    setEncVehicleId(dev.vehicle_id != null ? String(dev.vehicle_id) : "");
    setEncBoundPlate(dev.bound_license_plate || "");
    setEncStatus(dev.status);
    setEncMounted(dev.windshield_mounted === 1);
    setEncMigrated(dev.esnc_migrated === 1);
    setEncNotes(dev.notes || "");
    setSubTab("ENC");
  };

  const handleSaveEnc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrolibertas) return;

    const serialCheck = validateEncSerial(encSerial);
    if (!serialCheck.valid) {
      showMsg("error", serialCheck.reason || "Neispravan serijski broj ENC-a.");
      return;
    }

    setSavingEnc(true);
    try {
      const payload = {
        serial_number: serialCheck.normalized,
        barcode: encBarcode.trim() || serialCheck.normalized,
        device_type: encType,
        vehicle_category: encCategory,
        emission_class: encEmission,
        account_id: encAccountId ? Number(encAccountId) : null,
        vehicle_id: encVehicleId ? Number(encVehicleId) : null,
        bound_license_plate: normalizeLicensePlate(encBoundPlate),
        plate_country: "HR",
        windshield_mounted: encMounted ? 1 : 0,
        esnc_migrated: encMigrated ? 1 : 0,
        status: encStatus,
        notes: encNotes.trim(),
      };
      const url = editingEncId
        ? `/api/crolibertas/enc/${editingEncId}`
        : "/api/crolibertas/enc";
      const method = editingEncId ? "PUT" : "POST";
      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const resData = await res.json();
      if (!res.ok) {
        showMsg(
          "error",
          resData.error || "Greška pri spremanju ENC uređaja."
        );
        return;
      }
      showMsg(
        "success",
        editingEncId
          ? `ENC uređaj ${serialCheck.normalized} je ažuriran.`
          : `ENC uređaj ${serialCheck.normalized} je dodan.`
      );
      resetEncForm();
      await onRefresh();
    } finally {
      setSavingEnc(false);
    }
  };

  const handleQuickEncStatus = async (
    dev: CrolibertasEncDevice,
    nextStatus: CrolibertasDeviceStatus,
    detachVehicle = false
  ) => {
    if (!canManageCrolibertas) return;
    const res = await apiFetch(`/api/crolibertas/enc/${dev.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: nextStatus,
        ...(detachVehicle ? { vehicle_id: null, bound_license_plate: "" } : {}),
      }),
    });
    if (res.ok) {
      showMsg(
        "success",
        `Status ENC uređaja ${dev.serial_number} promijenjen u ${
          DEVICE_STATUS_LABELS[nextStatus] || nextStatus
        }.`
      );
      await onRefresh();
    }
  };

  const handleDeleteEnc = async (dev: CrolibertasEncDevice) => {
    if (!canManageCrolibertas) return;
    if (!confirm(`Obrisati ENC uređaj ${dev.serial_number}?`)) return;
    const res = await apiFetch(`/api/crolibertas/enc/${dev.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showMsg("success", `ENC uređaj ${dev.serial_number} je obrisan.`);
      await onRefresh();
    }
  };

  // --- ACCOUNTS & TOP-UP STATE ---
  const prepaidAccounts = useMemo(
    () => data.accounts.filter((a) => a.payment_model === "PREPAID"),
    [data.accounts]
  );

  const [topupAccountId, setTopupAccountId] = useState<string>(
    prepaidAccounts[0] ? String(prepaidAccounts[0].id) : ""
  );
  const [topupAmount, setTopupAmount] = useState<number>(100);
  const [topupChannel, setTopupChannel] =
    useState<CrolibertasPaymentChannel>("KARTICA");
  const [topupDate, setTopupDate] = useState<string>(todayStr);
  const [topupRef, setTopupRef] = useState<string>("");
  const [topupDesc, setTopupDesc] = useState<string>("");
  const [savingTopup, setSavingTopup] = useState(false);

  const activeTopupAccount = useMemo(
    () =>
      data.accounts.find((a) => String(a.id) === topupAccountId) ||
      prepaidAccounts[0] ||
      data.accounts[0] ||
      null,
    [data.accounts, prepaidAccounts, topupAccountId]
  );

  const hub3Ref = useMemo(
    () =>
      formatHub3Reference(activeTopupAccount?.account_number || "") ||
      "420000000000",
    [activeTopupAccount]
  );

  const handleTopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrolibertas) return;
    if (!activeTopupAccount) {
      showMsg("error", "Prvo dodajte Crolibertas račun za nadoplatu.");
      return;
    }
    if (topupAmount <= 0) {
      showMsg("error", "Iznos kupnje kredita mora biti veći od 0 €.");
      return;
    }
    setSavingTopup(true);
    try {
      const res = await apiFetch("/api/crolibertas/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_type: "NADOPLATA",
          tx_date: topupDate || todayStr,
          account_id: activeTopupAccount.id,
          operator: activeTopupAccount.operator,
          detection_method: "KUPNJA_KREDITA",
          payment_channel: topupChannel,
          gross_amount_eur: round2(topupAmount),
          discount_pct: 0,
          amount_eur: round2(topupAmount),
          reference_number:
            topupRef.trim() ||
            (topupChannel === "VIRMAN_IBAN"
              ? `HR00 ${hub3Ref}`
              : `TOPUP-${Date.now().toString().slice(-6)}`),
          description:
            topupDesc.trim() ||
            `Kupnja kredita (${
              TOPUP_CHANNEL_LABELS[topupChannel] || topupChannel
            })`,
        }),
      });
      const resData = await res.json();
      if (!res.ok) {
        showMsg("error", resData.error || "Greška pri kupnji kredita.");
        return;
      }
      showMsg(
        "success",
        `Kupljeno ${formatEur(topupAmount)} kredita na račun "${
          activeTopupAccount.name
        }". Novi saldo: ${formatEur(
          resData.balance_after_eur ?? activeTopupAccount.balance_eur + topupAmount
        )}.`
      );
      setTopupRef("");
      setTopupDesc("");
      await onRefresh();
    } finally {
      setSavingTopup(false);
    }
  };

  // Account Create/Edit form
  const [editingAccId, setEditingAccId] = useState<number | null>(null);
  const [accName, setAccName] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [accOperator, setAccOperator] = useState<CrolibertasOperator>(
    "CROLIBERTAS_UNIFIED"
  );
  const [accModel, setAccModel] =
    useState<CrolibertasPaymentModel>("PREPAID");
  const [accBalance, setAccBalance] = useState<number>(0);
  const [accThreshold, setAccThreshold] = useState<number>(30);
  const [accCardBrand, setAccCardBrand] = useState("");
  const [accCardLast4, setAccCardLast4] = useState("");
  const [accCardExpiry, setAccCardExpiry] = useState("");
  const [accDiscount, setAccDiscount] = useState<number>(
    CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT
  );
  const [accAutoTopup, setAccAutoTopup] = useState<boolean>(false);
  const [accAutoTopupAmount, setAccAutoTopupAmount] = useState<number>(100);
  const [accStatus, setAccStatus] =
    useState<CrolibertasAccountStatus>("AKTIVAN");
  const [savingAcc, setSavingAcc] = useState(false);

  const resetAccountForm = () => {
    setEditingAccId(null);
    setAccName("");
    setAccNumber("");
    setAccOperator("CROLIBERTAS_UNIFIED");
    setAccModel("PREPAID");
    setAccBalance(0);
    setAccThreshold(30);
    setAccCardBrand("");
    setAccCardLast4("");
    setAccCardExpiry("");
    setAccDiscount(CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT);
    setAccAutoTopup(false);
    setAccAutoTopupAmount(100);
    setAccStatus("AKTIVAN");
  };

  const startEditAccount = (acc: CrolibertasAccount) => {
    setEditingAccId(acc.id);
    setAccName(acc.name);
    setAccNumber(acc.account_number);
    setAccOperator(acc.operator);
    setAccModel(acc.payment_model);
    setAccBalance(acc.balance_eur);
    setAccThreshold(acc.low_balance_threshold_eur);
    setAccCardBrand(acc.card_brand || "");
    setAccCardLast4(acc.card_last4 || "");
    setAccCardExpiry(acc.card_expiry || "");
    setAccDiscount(acc.discount_pct);
    setAccAutoTopup(acc.auto_topup_enabled === 1);
    setAccAutoTopupAmount(acc.auto_topup_amount_eur || 50);
    setAccStatus(acc.status);
    setSubTab("ACCOUNTS");
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrolibertas) return;
    if (!accName.trim()) {
      showMsg("error", "Naziv računa je obavezan.");
      return;
    }
    setSavingAcc(true);
    try {
      const payload = {
        name: accName.trim(),
        account_number: accNumber.trim(),
        operator: accOperator,
        payment_model: accModel,
        balance_eur: Number(accBalance || 0),
        low_balance_threshold_eur: Number(accThreshold || 0),
        card_brand: accCardBrand.trim(),
        card_last4: accCardLast4.trim().slice(-4),
        card_expiry: accCardExpiry.trim(),
        discount_pct: Number(accDiscount || 0),
        auto_topup_enabled: accAutoTopup ? 1 : 0,
        auto_topup_amount_eur: Number(accAutoTopupAmount || 50),
        status: accStatus,
      };
      const url = editingAccId
        ? `/api/crolibertas/accounts/${editingAccId}`
        : "/api/crolibertas/accounts";
      const method = editingAccId ? "PUT" : "POST";
      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const resData = await res.json();
      if (!res.ok) {
        showMsg("error", resData.error || "Greška pri spremanju računa.");
        return;
      }
      showMsg(
        "success",
        editingAccId
          ? `Račun "${accName}" je ažuriran.`
          : `Novi račun "${accName}" je dodan.`
      );
      resetAccountForm();
      await onRefresh();
    } finally {
      setSavingAcc(false);
    }
  };

  const handleDeleteAccount = async (acc: CrolibertasAccount) => {
    if (!canManageCrolibertas) return;
    if (!confirm(`Obrisati Crolibertas račun "${acc.name}"?`)) return;
    const res = await apiFetch(`/api/crolibertas/accounts/${acc.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showMsg("success", `Račun "${acc.name}" je obrisan.`);
      await onRefresh();
    }
  };

  // --- PASSAGES & CALCULATOR STATE ---
  const [passPresetId, setPassPresetId] = useState<string>(
    CROLIBERTAS_ROUTE_PRESETS[0].id
  );
  const [passOriginCity, setPassOriginCity] = useState("Zagreb");
  const [passDestCity, setPassDestCity] = useState("Split");
  const [passHighway, setPassHighway] = useState("A1");
  const [passEntryPoint, setPassEntryPoint] = useState("Zagreb (Lučko)");
  const [passExitPoint, setPassExitPoint] = useState("Split (Dugopolje)");
  const [passOperator, setPassOperator] = useState<CrolibertasOperator>("HAC");
  const [passDistanceKm, setPassDistanceKm] = useState<number>(410);
  const [passBaseCat1, setPassBaseCat1] = useState<number>(24.0);
  const [passEnrollmentId, setPassEnrollmentId] = useState<string>(
    data.enrollments[0] ? String(data.enrollments[0].id) : ""
  );
  const [passCategory, setPassCategory] =
    useState<CrolibertasVehicleCategory>(
      data.enrollments[0]?.vehicle_category || "I"
    );
  const [passEmission, setPassEmission] = useState<CrolibertasEmissionClass>(
    data.enrollments[0]?.emission_class || "EURO_VI"
  );
  const [passBillingMode, setPassBillingMode] =
    useState<CrolibertasBillingMode>(data.enrollments[0]?.billing_mode || "ENC");
  const [passRoundTrip, setPassRoundTrip] = useState<boolean>(false);
  const [passWinterDiscount, setPassWinterDiscount] = useState<boolean>(false);
  const [passTxDate, setPassTxDate] = useState<string>(todayStr);
  const [passOrderId, setPassOrderId] = useState<string>("");
  const [passSyncToOrder, setPassSyncToOrder] = useState<boolean>(true);
  const [savingPass, setSavingPass] = useState(false);

  const [txTypeFilter, setTxTypeFilter] = useState<string>("ALL");
  const [txSearch, setTxSearch] = useState<string>("");

  const selectedPassEnrollment = useMemo(
    () =>
      data.enrollments.find((e) => String(e.id) === passEnrollmentId) || null,
    [data.enrollments, passEnrollmentId]
  );

  const selectedPassAccount = useMemo(
    () =>
      selectedPassEnrollment?.account_id
        ? data.accounts.find(
            (a) => a.id === selectedPassEnrollment.account_id
          ) || null
        : data.accounts[0] || null,
    [data.accounts, selectedPassEnrollment]
  );

  const handleSelectEnrollmentForPassage = (idStr: string) => {
    setPassEnrollmentId(idStr);
    const enr = data.enrollments.find((e) => String(e.id) === idStr);
    if (enr) {
      setPassCategory(enr.vehicle_category);
      setPassEmission(enr.emission_class);
      setPassBillingMode(enr.billing_mode);
    }
  };

  const handleSelectPreset = (presetId: string) => {
    setPassPresetId(presetId);
    const preset = CROLIBERTAS_ROUTE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setPassOriginCity(preset.origin);
    setPassDestCity(preset.destination);
    setPassHighway(preset.highway);
    setPassEntryPoint(preset.entryPoint);
    setPassExitPoint(preset.exitPoint);
    setPassOperator(preset.operator);
    setPassDistanceKm(preset.distanceKm);
    setPassBaseCat1(preset.baseCat1TollEur);
  };

  const handleComputeCityRoute = () => {
    const route = computeOptimalRoute(passOriginCity, passDestCity);
    setPassHighway(route.highwaysUsed.join("/") || "A1");
    setPassEntryPoint(route.origin.name);
    setPassExitPoint(route.destination.name);
    setPassDistanceKm(route.distanceKm);
    setPassBaseCat1(route.estimatedTollEur);
    setPassOperator(inferOperatorFromHighways(route.highwaysUsed));
  };

  const tollCalc = useMemo(
    () =>
      calculateCrolibertasToll({
        baseCat1TollEur: passBaseCat1,
        vehicleCategory: passCategory,
        billingMode: passBillingMode,
        accountDiscountPct:
          selectedPassAccount?.discount_pct ??
          CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT,
        emissionClass: passEmission,
        roundTrip: passRoundTrip,
        applyWinterDiscount: passWinterDiscount,
      }),
    [
      passBaseCat1,
      passCategory,
      passBillingMode,
      selectedPassAccount,
      passEmission,
      passRoundTrip,
      passWinterDiscount,
    ]
  );

  const handleRecordPassage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrolibertas) return;
    if (tollCalc.netTollEur <= 0) {
      showMsg("error", "Iznos cestarine za evidentiranje mora biti veći od 0 €.");
      return;
    }
    setSavingPass(true);
    try {
      const effectivePlate =
        selectedPassEnrollment?.license_plate ||
        vehicles.find((v) => v.active === 1)?.license_plate ||
        "";
      const totalKm = passRoundTrip ? passDistanceKm * 2 : passDistanceKm;
      const syncOrder = Boolean(
        passSyncToOrder && passOrderId && canManageTravelOrders
      );

      const res = await apiFetch("/api/crolibertas/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_type: "PROLAZ",
          tx_date: passTxDate || todayStr,
          account_id: selectedPassAccount?.id || null,
          enrollment_id: selectedPassEnrollment?.id || null,
          enc_device_id:
            passBillingMode === "ENC"
              ? selectedPassEnrollment?.enc_device_id || null
              : null,
          vehicle_id: selectedPassEnrollment?.vehicle_id || null,
          travel_order_id: passOrderId ? Number(passOrderId) : null,
          license_plate: effectivePlate,
          operator: passOperator,
          highway: passHighway,
          entry_point: passEntryPoint,
          exit_point: passExitPoint,
          distance_km: totalKm,
          vehicle_category: passCategory,
          detection_method:
            passBillingMode === "ENC" ? "ENC_DSRC" : "ALPR_KAMERA",
          payment_channel:
            selectedPassAccount?.payment_model === "PREPAID"
              ? "PREPAID"
              : "POSTPAID",
          gross_amount_eur: tollCalc.grossTollEur,
          discount_pct: tollCalc.effectiveDiscountPct,
          amount_eur: tollCalc.netTollEur,
          reference_number: `CRO-${Date.now().toString().slice(-6)}`,
          description: `Crolibertas ${passHighway}: ${passEntryPoint} – ${passExitPoint}${
            passRoundTrip ? " (povratno)" : ""
          } [${passBillingMode}]`,
          syncToTravelOrderExpense: syncOrder,
        }),
      });
      const resData = await res.json();
      if (!res.ok) {
        showMsg("error", resData.error || "Greška pri evidentiranju prolaza.");
        return;
      }
      showMsg(
        "success",
        `Prolaz ${passEntryPoint} – ${passExitPoint} (${formatEur(
          tollCalc.netTollEur
        )}) je evidentiran${
          syncOrder ? " i dodan kao trošak cestarine u putni nalog." : "."
        }`
      );
      await onRefresh();
    } finally {
      setSavingPass(false);
    }
  };

  const handleDeleteTx = async (txId: number) => {
    if (!canManageCrolibertas) return;
    if (
      !confirm(
        "Obrisati ovu Crolibertas transakciju? Ako je povezana s prepaid računom, saldo će biti automatski vraćen."
      )
    ) {
      return;
    }
    const res = await apiFetch(`/api/crolibertas/transactions/${txId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showMsg("success", "Transakcija je obrisana i saldo je usklađen.");
      await onRefresh();
    }
  };

  const handleQuickAction = async (
    item: CrolibertasVehicleCompliance,
    actionHint?: string
  ) => {
    if (!canManageCrolibertas) return;
    if (actionHint === "ENROLL" && item.vehicle) {
      startEnrollVehicle(item.vehicle);
      return;
    }
    if (actionHint === "SYNC_PLATE" && item.vehicle && item.enrollment) {
      setBusyId(item.key);
      try {
        const res = await apiFetch(
          `/api/crolibertas/enrollments/${item.enrollment.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              license_plate: item.vehicle.license_plate,
            }),
          }
        );
        if (res.ok) {
          showMsg(
            "success",
            `Registarska oznaka u ESNC-u i na ENC uređaju usklađena je na ${item.vehicle.license_plate}.`
          );
          await onRefresh();
        }
      } finally {
        setBusyId("");
      }
      return;
    }
    if (actionHint === "VERIFY_DOCS" && item.enrollment) {
      setBusyId(item.key);
      try {
        const res = await apiFetch(
          `/api/crolibertas/enrollments/${item.enrollment.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ docs_verified: 1 }),
          }
        );
        if (res.ok) {
          showMsg(
            "success",
            `Dokumentacija vozila ${item.licensePlate} označena je kao provjerena (čl. 20.).`
          );
          await onRefresh();
        }
      } finally {
        setBusyId("");
      }
      return;
    }
    if (actionHint === "TOPUP") {
      if (item.account) setTopupAccountId(String(item.account.id));
      setSubTab("ACCOUNTS");
      return;
    }
    if (actionHint === "UPDATE_CARD" && item.account) {
      startEditAccount(item.account);
      return;
    }
    if (actionHint === "FIX_ENC") {
      if (item.encDevice) startEditEnc(item.encDevice);
      else setSubTab("ENC");
      return;
    }
    if (actionHint === "FIX_ENROLLMENT" && item.enrollment) {
      startEditEnrollment(item.enrollment);
      return;
    }
    if (actionHint === "FIX_ACCOUNT") {
      setSubTab("ACCOUNTS");
    }
  };

  const filteredTransactions = useMemo(() => {
    return data.transactions.filter((tx) => {
      if (txTypeFilter !== "ALL" && tx.tx_type !== txTypeFilter) return false;
      if (!txSearch.trim()) return true;
      const q = txSearch.toLowerCase();
      return (
        (tx.license_plate || "").toLowerCase().includes(q) ||
        (tx.highway || "").toLowerCase().includes(q) ||
        (tx.entry_point || "").toLowerCase().includes(q) ||
        (tx.exit_point || "").toLowerCase().includes(q) ||
        (tx.description || "").toLowerCase().includes(q) ||
        (tx.travel_order_number || "").toLowerCase().includes(q) ||
        (tx.reference_number || "").toLowerCase().includes(q)
      );
    });
  }, [data.transactions, txTypeFilter, txSearch]);

  const handleExportCsv = () => {
    if (filteredTransactions.length === 0) return;
    const csv = exportCrolibertasTransactionsToCsv(filteredTransactions);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `crolibertas_transakcije_${todayStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Crolibertas (ESNC) — Jedinstveni sustav naplate cestarine
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                HAC · Bina-Istra · AZM
              </span>
              <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 font-mono">
                {daysUntilLaunch > 0
                  ? `Puna primjena 01.03.2027. (za ${daysUntilLaunch} d)`
                  : "Aktivno od 01.03.2027."}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Slobodni protok bez rampi (MLFF): upravljanje ENC uređajima (1:1
              veza s tablicom), ALPR prijavama, kupnjom kredita i automatskim
              obračunom cestarina.
            </p>
          </div>
        </div>

        {canManageCrolibertas && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSubTab("ACCOUNTS")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3.5 py-2 text-xs font-semibold transition cursor-pointer"
            >
              <Wallet className="w-4 h-4" />
              <span>Kupi kredit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                resetEnrollmentForm();
                setSubTab("ENROLLMENTS");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Prijavi vozilo u ESNC</span>
            </button>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Spremnost voznog parka
            </span>
            <ShieldCheck
              className={`w-4 h-4 ${
                fleetSummary.readinessPct === 100
                  ? "text-emerald-600"
                  : "text-amber-600"
              }`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {fleetSummary.readinessPct}%
            </span>
            <span className="text-xs text-slate-500">
              ({fleetSummary.greenCount}/{fleetSummary.totalEvaluated} zelena traka)
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                fleetSummary.readinessPct >= 80
                  ? "bg-emerald-500"
                  : "bg-amber-500"
              }`}
              style={{ width: `${fleetSummary.readinessPct}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Ukupni Prepaid kredit
            </span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatEur(fleetSummary.totalPrepaidBalanceEur)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {prepaidAccounts.length} prepaid ·{" "}
            {data.accounts.length - prepaidAccounts.length} postpaid računa
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              ENC uređaji (1:1 s vozilom)
            </span>
            <Radio className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {fleetSummary.activeEncCount} aktivnih
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {fleetSummary.freeEncCount} slobodnih / pričuvnih od{" "}
            {data.encDevices.length} ukupno
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Usklađenost (NN 156/2025)
            </span>
            <ShieldAlert
              className={`w-4 h-4 ${
                fleetSummary.errorCount > 0
                  ? "text-red-600"
                  : fleetSummary.warningCount > 0
                  ? "text-amber-600"
                  : "text-emerald-600"
              }`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                fleetSummary.errorCount > 0 ? "text-red-700" : "text-slate-900"
              }`}
            >
              {fleetSummary.errorCount} kritičnih
            </span>
            <span className="text-xs text-amber-700 font-medium">
              · {fleetSummary.warningCount} upozorenja
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {fleetSummary.yellowCount} žuta traka · {fleetSummary.blockedCount}{" "}
            rizik penala 120 €
          </div>
        </div>
      </div>

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <span className="font-medium">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1.5 rounded-2xl border border-slate-200/70">
        {(
          [
            {
              id: "OVERVIEW",
              label: "Pregled i usklađenost",
              badge:
                fleetSummary.errorCount + fleetSummary.warningCount > 0
                  ? fleetSummary.errorCount + fleetSummary.warningCount
                  : undefined,
            },
            {
              id: "ENROLLMENTS",
              label: "Registarske tablice i vozila",
              badge: data.enrollments.length,
            },
            {
              id: "ENC",
              label: "ENC uređaji",
              badge: data.encDevices.length,
            },
            {
              id: "ACCOUNTS",
              label: "Računi i kupnja kredita",
              badge: data.accounts.length,
            },
            {
              id: "PASSAGES",
              label: "Prolazi i kalkulator",
              badge: data.transactions.length,
            },
          ] as Array<{ id: SubTab; label: string; badge?: number }>
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                active
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                    active
                      ? "bg-blue-50 text-blue-700"
                      : "bg-slate-200/80 text-slate-600"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: OVERVIEW & COMPLIANCE */}
      {subTab === "OVERVIEW" && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Status vozila i provjera spremnosti za Crolibertas (ESNC)
                </h3>
                <p className="text-xs text-slate-500">
                  Svako aktivno vozilo i prijavljena tablica automatski se
                  provjeravaju prema Zakonu o naplati cestarine (NN 156/2025).
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRefresh()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Osvježi provjeru</span>
              </button>
            </div>

            {fleetSummary.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Nema aktivnih vozila u evidenciji. Dodajte vozila u Matičnim
                podacima ili prijavite vanjsko vozilo na kartici &quot;Registarske
                tablice i vozila&quot;.
              </div>
            ) : (
              <div className="space-y-3">
                {fleetSummary.items.map((item) => {
                  const laneBadge =
                    LANE_BADGE_CLASS[item.laneStatus] ||
                    LANE_BADGE_CLASS.ZUTA_TRAKA;
                  return (
                    <div
                      key={item.key}
                      className="rounded-2xl border border-slate-200/90 bg-slate-50/40 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono font-bold text-sm text-slate-900 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                            {item.licensePlate || "—"}
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {item.vehicle
                                ? item.vehicle.make_model
                                : "Vanjsko / Najam vozilo"}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.enrollment
                                ? `Skupina ${item.enrollment.vehicle_category} · ${
                                    BILLING_MODE_LABELS[
                                      item.enrollment.billing_mode
                                    ]
                                  }${
                                    item.encDevice
                                      ? ` · ENC ${item.encDevice.serial_number}`
                                      : ""
                                  }${
                                    item.account
                                      ? ` · ${item.account.name}`
                                      : ""
                                  }`
                                : "Vozilo još nije prijavljeno u ESNC sustav"}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {item.account?.payment_model === "PREPAID" && (
                            <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-xs font-mono font-semibold text-slate-800">
                              Saldo: {formatEur(item.account.balance_eur)}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${laneBadge}`}
                          >
                            {item.laneStatus === "ZELENA_TRAKA" ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            {LANE_STATUS_LABELS[item.laneStatus]}
                          </span>
                        </div>
                      </div>

                      {item.issues.length > 0 ? (
                        <div className="space-y-1.5">
                          {item.issues.map((iss, idx) => (
                            <div
                              key={`${item.key}-${iss.code}-${idx}`}
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                iss.severity === "error"
                                  ? "bg-red-50/90 border-red-200 text-red-900"
                                  : iss.severity === "warning"
                                  ? "bg-amber-50/90 border-amber-200 text-amber-900"
                                  : "bg-blue-50/90 border-blue-200 text-blue-900"
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                {iss.severity === "info" ? (
                                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                )}
                                <span>{iss.message}</span>
                              </div>
                              {canManageCrolibertas && iss.actionHint && (
                                <button
                                  type="button"
                                  disabled={busyId === item.key}
                                  onClick={() =>
                                    handleQuickAction(item, iss.actionHint)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition cursor-pointer shrink-0"
                                >
                                  <span>
                                    {iss.actionHint === "ENROLL"
                                      ? "Uključi u ESNC"
                                      : iss.actionHint === "SYNC_PLATE"
                                      ? "Uskladi tablicu"
                                      : iss.actionHint === "TOPUP"
                                      ? "Nadoplati kredit"
                                      : iss.actionHint === "UPDATE_CARD"
                                      ? "Ažuriraj karticu"
                                      : iss.actionHint === "VERIFY_DOCS"
                                      ? "Potvrdi dokumentaciju"
                                      : iss.actionHint === "FIX_ENC"
                                      ? "Uredi ENC"
                                      : "Ispravi prijavu"}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            Svi podaci (tablica, sredstvo plaćanja, dokumentacija)
                            su usklađeni za slobodni protok bez zaustavljanja.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Legal Cheat Sheet */}
          <div className="bg-slate-900 text-slate-100 rounded-2xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-bold">
                Ključne obveze za poslovne korisnike — Zakon o naplati cestarine
                (NN 156/2025)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-300">
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
                <div className="font-semibold text-white">
                  1. ENC obvezan &gt; 3,5 t (1:1 pravilo)
                </div>
                <p>
                  Teška vozila (III/IV) moraju koristiti ENC montiran na
                  vjetrobranu. Zabranjeno je prebacivanje uređaja između vozila
                  bez ažuriranja registarske oznake (čl. 16., 19.).
                </p>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
                <div className="font-semibold text-white">
                  2. ALPR za laka vozila (≤ 3,5 t)
                </div>
                <p>
                  Osobna i laka vozila mogu birati između ENC uređaja (s
                  popustom) ili automatskog očitanja tablice kamerama uz
                  prijavljenu bankovnu karticu / račun.
                </p>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
                <div className="font-semibold text-white">
                  3. Istek kartice = odjava (čl. 17.)
                </div>
                <p>
                  Kad povezana kartica istekne ili prepaid račun nema kredita,
                  vozilo se smatra odjavljenim. Prolazak bez prijave nosi{" "}
                  <strong className="text-amber-300">
                    {CROLIBERTAS_STATUTORY_PENALTY_EUR} € penala
                  </strong>{" "}
                  povrh cestarine.
                </p>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
                <div className="font-semibold text-white">
                  4. Točnost podataka (čl. 20., 53.)
                </div>
                <p>
                  Predaja netočnih podataka ili nevjerodostojne dokumentacije za
                  ENC kažnjava se za pravne osobe od{" "}
                  <strong className="text-amber-300">1.000 do 1.900 €</strong>{" "}
                  (odgovorna osoba 300–600 €).
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: ENROLLMENTS & LICENSE PLATES */}
      {subTab === "ENROLLMENTS" && (
        <div className="space-y-6">
          {canManageCrolibertas && (
            <form
              onSubmit={handleSaveEnrollment}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Car className="w-5 h-5 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingEnrollmentId
                      ? "Uredi ESNC prijavu vozila i tablice"
                      : "Nova prijava vozila / registarske oznake u Crolibertas (ESNC)"}
                  </h3>
                </div>
                {editingEnrollmentId && (
                  <button
                    type="button"
                    onClick={resetEnrollmentForm}
                    className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Odustani od uređivanja
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vozilo iz voznog parka
                  </label>
                  <select
                    value={enrVehicleId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEnrVehicleId(val);
                      const v = vehicles.find((x) => String(x.id) === val);
                      if (v) setEnrPlate(v.license_plate);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">
                      -- Vanjsko / najam vozilo (ručno) --
                    </option>
                    {vehicles
                      .filter((v) => v.active === 1)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          [{v.ownership_type}] {v.make_model} ({v.license_plate})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Registarska oznaka *
                  </label>
                  <input
                    type="text"
                    value={enrPlate}
                    onChange={(e) =>
                      setEnrPlate(e.target.value.toUpperCase())
                    }
                    placeholder="ZG-4582-HR"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Država tablice
                  </label>
                  <select
                    value={enrCountry}
                    onChange={(e) => setEnrCountry(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="HR">HR — Hrvatska</option>
                    <option value="SI">SI — Slovenija</option>
                    <option value="DE">DE — Njemačka</option>
                    <option value="AT">AT — Austrija</option>
                    <option value="IT">IT — Italija</option>
                    <option value="HU">HU — Mađarska</option>
                    <option value="BA">BA — BiH</option>
                    <option value="RS">RS — Srbija</option>
                    <option value="EU">EU — Ostalo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Skupina vozila
                  </label>
                  <select
                    value={enrCategory}
                    onChange={(e) => {
                      const cat = e.target.value as CrolibertasVehicleCategory;
                      setEnrCategory(cat);
                      const meta = VEHICLE_CATEGORY_META[cat];
                      setEnrWeightKg(meta.maxWeightHintKg);
                      if (meta.requiresEnc) setEnrBillingMode("ENC");
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.values(VEHICLE_CATEGORY_META).map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Emisijski razred (EURO)
                  </label>
                  <select
                    value={enrEmission}
                    onChange={(e) =>
                      setEnrEmission(e.target.value as CrolibertasEmissionClass)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.values(EMISSION_CLASS_META).map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Najveća dopuštena masa (kg)
                  </label>
                  <input
                    type="number"
                    min={100}
                    value={enrWeightKg}
                    onChange={(e) => {
                      const w = Number(e.target.value) || 0;
                      setEnrWeightKg(w);
                      if (w > 3500) setEnrBillingMode("ENC");
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Model naplate u ESNC-u
                  </label>
                  <select
                    value={enrBillingMode}
                    onChange={(e) =>
                      setEnrBillingMode(e.target.value as CrolibertasBillingMode)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="ENC">ENC uređaj (DSRC 5,8 GHz)</option>
                    <option
                      value="ALPR"
                      disabled={isHeavyCategory(enrCategory, enrWeightKg)}
                    >
                      ALPR očitanje tablice (samo ≤ 3,5 t)
                    </option>
                  </select>
                  {isHeavyCategory(enrCategory, enrWeightKg) && (
                    <p className="text-[10px] text-amber-700 mt-1">
                      Vozila &gt; 3,5 t (III/IV) moraju imati ENC.
                    </p>
                  )}
                </div>

                {enrBillingMode === "ENC" ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Povezani ENC uređaj (1:1)
                    </label>
                    <select
                      value={enrEncId}
                      onChange={(e) => setEnrEncId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="">-- Odaberite ENC uređaj --</option>
                      {data.encDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.serial_number} ({DEVICE_STATUS_LABELS[d.status]})
                          {d.bound_license_plate
                            ? ` [${d.bound_license_plate}]`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Vrijedi do (npr. za najam vozila)
                    </label>
                    <HrDateInput
                      value={enrValidUntil}
                      onChange={setEnrValidUntil}
                      allowClear
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Povezani račun / kartica
                  </label>
                  <select
                    value={enrAccountId}
                    onChange={(e) => setEnrAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Odaberite račun --</option>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({PAYMENT_MODEL_LABELS[a.payment_model]})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status u ESNC-u
                  </label>
                  <select
                    value={enrStatus}
                    onChange={(e) =>
                      setEnrStatus(
                        e.target.value as CrolibertasEnrollmentStatus
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.entries(ENROLLMENT_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Napomena
                  </label>
                  <input
                    type="text"
                    value={enrNotes}
                    onChange={(e) => setEnrNotes(e.target.value)}
                    placeholder="npr. Službeno vozilo / najam na određeno vrijeme..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enrDocsVerified}
                    onChange={(e) => setEnrDocsVerified(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    Dokumentacija vozila (prometna dozvola, kategorija, EURO
                    norma) provjerena prema čl. 20.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={savingEnr}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {savingEnr
                      ? "Spremanje..."
                      : editingEnrollmentId
                      ? "Spremi promjene"
                      : "Uključi vozilo u ESNC"}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Enrollments Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Prijavljene registarske tablice u sustavu ({data.enrollments.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500 uppercase">
                    <th className="py-2 pr-3">Tablica</th>
                    <th className="py-2 pr-3">Vozilo</th>
                    <th className="py-2 pr-3">Skupina / Masa</th>
                    <th className="py-2 pr-3">Model naplate</th>
                    <th className="py-2 pr-3">Račun / Kartica</th>
                    <th className="py-2 pr-3">Status</th>
                    {canManageCrolibertas && (
                      <th className="py-2 text-right">Akcije</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.enrollments.map((enr) => (
                    <tr key={enr.id}>
                      <td className="py-2.5 pr-3 font-mono font-bold text-slate-900">
                        {enr.license_plate}{" "}
                        <span className="text-[10px] font-normal text-slate-400">
                          ({enr.plate_country})
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {enr.vehicle_make_model || "Vanjsko / najam vozilo"}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-700">
                        {enr.vehicle_category} · {enr.max_weight_kg} kg
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            enr.billing_mode === "ENC"
                              ? "bg-blue-50 text-blue-800"
                              : "bg-purple-50 text-purple-800"
                          }`}
                        >
                          {enr.billing_mode}
                          {enr.enc_serial_number
                            ? ` (${enr.enc_serial_number})`
                            : ""}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {enr.account_name || "—"}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            enr.esnc_status === "UKLJUCENO"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          {ENROLLMENT_STATUS_LABELS[enr.esnc_status]}
                        </span>
                      </td>
                      {canManageCrolibertas && (
                        <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => startEditEnrollment(enr)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            title="Uredi prijavu"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEnrollment(enr)}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            title="Obriši prijavu"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: ENC DEVICES */}
      {subTab === "ENC" && (
        <div className="space-y-6">
          {canManageCrolibertas && (
            <form
              onSubmit={handleSaveEnc}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="w-5 h-5 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingEncId
                      ? "Uredi ENC / OBU uređaj"
                      : "Dodaj novi ENC / EETS uređaj"}
                  </h3>
                </div>
                {editingEncId && (
                  <button
                    type="button"
                    onClick={resetEncForm}
                    className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Odustani
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Serijski broj ENC uređaja *
                  </label>
                  <input
                    type="text"
                    value={encSerial}
                    onChange={(e) =>
                      setEncSerial(e.target.value.toUpperCase())
                    }
                    placeholder="420018472910"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Crtični kod (Barkod)
                  </label>
                  <input
                    type="text"
                    value={encBarcode}
                    onChange={(e) => setEncBarcode(e.target.value)}
                    placeholder="Opcionalno"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tip uređaja
                  </label>
                  <select
                    value={encType}
                    onChange={(e) =>
                      setEncType(e.target.value as CrolibertasDeviceType)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.entries(DEVICE_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategorija / EURO razred
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={encCategory}
                      onChange={(e) =>
                        setEncCategory(
                          e.target.value as CrolibertasVehicleCategory
                        )
                      }
                      className="rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white"
                    >
                      {Object.values(VEHICLE_CATEGORY_META).map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.code}
                        </option>
                      ))}
                    </select>
                    <select
                      value={encEmission}
                      onChange={(e) =>
                        setEncEmission(
                          e.target.value as CrolibertasEmissionClass
                        )
                      }
                      className="rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white"
                    >
                      {Object.values(EMISSION_CLASS_META).map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Povezano vozilo (1:1 pravilo)
                  </label>
                  <select
                    value={encVehicleId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEncVehicleId(val);
                      const v = vehicles.find((x) => String(x.id) === val);
                      if (v) {
                        setEncBoundPlate(v.license_plate);
                        if (encStatus === "SLOBODAN") setEncStatus("AKTIVAN");
                      } else {
                        setEncBoundPlate("");
                        if (encStatus === "AKTIVAN") setEncStatus("SLOBODAN");
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Slobodan / nije dodijeljen --</option>
                    {vehicles
                      .filter((v) => v.active === 1)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.make_model} ({v.license_plate})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vezana registarska oznaka
                  </label>
                  <input
                    type="text"
                    value={encBoundPlate}
                    onChange={(e) =>
                      setEncBoundPlate(e.target.value.toUpperCase())
                    }
                    placeholder="ZG-9012-AB"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Povezani račun
                  </label>
                  <select
                    value={encAccountId}
                    onChange={(e) => setEncAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Bez računa --</option>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status uređaja
                  </label>
                  <select
                    value={encStatus}
                    onChange={(e) =>
                      setEncStatus(e.target.value as CrolibertasDeviceStatus)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.entries(DEVICE_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={encMounted}
                      onChange={(e) => setEncMounted(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Montiran na vjetrobran</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={encMigrated}
                      onChange={(e) => setEncMigrated(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Potvrđen za Crolibertas ESNC</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={savingEnc}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {savingEnc
                      ? "Spremanje..."
                      : editingEncId
                      ? "Ažuriraj ENC"
                      : "Dodaj ENC uređaj"}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* ENC Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Evidencija ENC / OBU uređaja ({data.encDevices.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500 uppercase">
                    <th className="py-2 pr-3">Serijski broj</th>
                    <th className="py-2 pr-3">Tip / Skupina</th>
                    <th className="py-2 pr-3">Povezano vozilo i tablica</th>
                    <th className="py-2 pr-3">Račun</th>
                    <th className="py-2 pr-3">ESNC / Montaža</th>
                    <th className="py-2 pr-3">Status</th>
                    {canManageCrolibertas && (
                      <th className="py-2 text-right">Akcije</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.encDevices.map((dev) => {
                    const hubRef = formatHub3Reference(dev.serial_number);
                    return (
                      <tr key={dev.id}>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                            <span>{dev.serial_number}</span>
                            {hubRef && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(`enc-${dev.id}`, hubRef)
                                }
                                title="Kopiraj 12-znamenkasti poziv na broj"
                                className="p-1 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                              >
                                {copiedKey === `enc-${dev.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          <div>{DEVICE_TYPE_LABELS[dev.device_type]}</div>
                          <div className="text-[11px] text-slate-400">
                            Skupina {dev.vehicle_category} ·{" "}
                            {dev.emission_class}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          {dev.bound_license_plate || dev.vehicle_make_model ? (
                            <div>
                              <span className="font-mono font-semibold text-slate-900">
                                {dev.bound_license_plate || "—"}
                              </span>
                              {dev.vehicle_make_model && (
                                <div className="text-[11px] text-slate-500">
                                  {dev.vehicle_make_model}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">
                              Nije dodijeljen
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          {dev.account_name || "—"}
                        </td>
                        <td className="py-2.5 pr-3 space-x-1">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              dev.esnc_migrated === 1
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {dev.esnc_migrated === 1
                              ? "ESNC OK"
                              : "Čeka migraciju"}
                          </span>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              dev.windshield_mounted === 1
                                ? "bg-blue-50 text-blue-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {dev.windshield_mounted === 1
                              ? "Vjetrobran"
                              : "Nemontiran"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              dev.status === "AKTIVAN"
                                ? "bg-emerald-50 text-emerald-700"
                                : dev.status === "SLOBODAN"
                                ? "bg-slate-100 text-slate-700"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {DEVICE_STATUS_LABELS[dev.status]}
                          </span>
                        </td>
                        {canManageCrolibertas && (
                          <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                            {dev.status === "AKTIVAN" && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickEncStatus(dev, "SLOBODAN", true)
                                }
                                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                                title="Odspoji od vozila i oslobodi uređaj"
                              >
                                Odspoji
                              </button>
                            )}
                            {dev.status !== "NEISPRAVAN" && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickEncStatus(dev, "NEISPRAVAN", false)
                                }
                                className="rounded-lg border border-amber-200 px-2 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-50 cursor-pointer"
                                title="Označi kao neispravan"
                              >
                                Kvar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditEnc(dev)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                              title="Uredi"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEnc(dev)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              title="Obriši"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: ACCOUNTS & CREDIT TOP-UP */}
      {subTab === "ACCOUNTS" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Top-up (Kupnja kredita) + HUB-3 Generator */}
          <div className="xl:col-span-5 space-y-5">
            {canManageCrolibertas && (
              <form
                onSubmit={handleTopupSubmit}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Kupnja kredita (Nadoplata ESNC / ENC računa)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Trenutačno povećava raspoloživi prepaid saldo računa.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Račun za nadoplatu *
                  </label>
                  <select
                    value={activeTopupAccount ? String(activeTopupAccount.id) : ""}
                    onChange={(e) => setTopupAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — Saldo: {formatEur(a.balance_eur)} (
                        {PAYMENT_MODEL_LABELS[a.payment_model]})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Brzi odabir iznosa (min. 20 €)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[20, 50, 100, 200, 500].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopupAmount(amt)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-mono font-semibold transition cursor-pointer ${
                          topupAmount === amt
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {amt} €
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Iznos kredita (€) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={1}
                      value={topupAmount}
                      onChange={(e) =>
                        setTopupAmount(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kanal uplate
                    </label>
                    <select
                      value={topupChannel}
                      onChange={(e) =>
                        setTopupChannel(
                          e.target.value as CrolibertasPaymentChannel
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="KARTICA">Bankovna kartica (online)</option>
                      <option value="VIRMAN_IBAN">IBAN virman (HUB-3)</option>
                      <option value="KEKS_AIRCASH">KEKS Pay / Aircash</option>
                      <option value="BON_SMS">ENC bon / SMS</option>
                      <option value="GOTOVINA_URED">
                        Gotovina (prodajni ured)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Datum uplate
                    </label>
                    <HrDateInput
                      value={topupDate}
                      onChange={setTopupDate}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Referenca / Broj potvrde
                    </label>
                    <input
                      type="text"
                      value={topupRef}
                      onChange={(e) => setTopupRef(e.target.value)}
                      placeholder="Opcionalno"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* HUB-3 Virman Box */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">
                    Podaci za internet bankarstvo (HAC / Crolibertas virman)
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Primatelj: {HAC_TOPUP_RECIPIENT}
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-2.5 py-1.5">
                    <div>
                      <span className="text-[10px] text-slate-400 block">
                        IBAN primatelja
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {HAC_TOPUP_IBAN}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy("hac-iban", HAC_TOPUP_IBAN)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedKey === "hac-iban" ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Kopiraj</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-2.5 py-1.5">
                    <div>
                      <span className="text-[10px] text-slate-400 block">
                        Model i poziv na broj (prvih 12 znamenki)
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        HR00 {hub3Ref}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy("hub3-ref", hub3Ref)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedKey === "hub3-ref" ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Kopiraj</span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingTopup || !activeTopupAccount}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs py-2.5 px-4 shadow-xs transition cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  <span>
                    {savingTopup
                      ? "Evidentiranje uplate..."
                      : `Kupi ${formatEur(topupAmount)} kredita`}
                  </span>
                </button>
              </form>
            )}
          </div>

          {/* Right: Accounts list + Add/Edit Account */}
          <div className="xl:col-span-7 space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Crolibertas računi i sredstva plaćanja ({data.accounts.length})
              </h3>
              <div className="space-y-2.5">
                {data.accounts.map((acc) => {
                  const cardCheck =
                    acc.payment_model === "POSTPAID_CARD"
                      ? getCardExpiryStatus(acc.card_expiry)
                      : null;
                  return (
                    <div
                      key={acc.id}
                      className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {acc.name}
                          </span>
                          <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {PAYMENT_MODEL_LABELS[acc.payment_model]}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              acc.status === "AKTIVAN"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {ACCOUNT_STATUS_LABELS[acc.status]}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          Br. računa: {acc.account_number || "—"} · Popust:{" "}
                          {acc.discount_pct}%
                          {acc.card_last4
                            ? ` · ${acc.card_brand || "Kartica"} •••• ${
                                acc.card_last4
                              } (istek: ${formatIsoMonthNumericHr(acc.card_expiry)})`
                            : ""}
                        </div>
                        {cardCheck?.status === "EXPIRED" && (
                          <div className="text-[11px] font-semibold text-red-700">
                            Kartica je istekla — vozila su automatski odjavljena
                            (čl. 17.)!
                          </div>
                        )}
                        {cardCheck?.status === "EXPIRING_SOON" && (
                          <div className="text-[11px] font-semibold text-amber-700">
                            Kartica istječe za {cardCheck.daysRemaining} dana —
                            ažurirajte podatke na vrijeme.
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {acc.payment_model === "PREPAID" && (
                          <div className="text-right mr-1">
                            <div className="text-[10px] text-slate-400">
                              Raspoloživi saldo
                            </div>
                            <div
                              className={`text-base font-bold font-mono ${
                                acc.balance_eur <= 0
                                  ? "text-red-700"
                                  : acc.balance_eur <=
                                    acc.low_balance_threshold_eur
                                  ? "text-amber-700"
                                  : "text-emerald-700"
                              }`}
                            >
                              {formatEur(acc.balance_eur)}
                            </div>
                          </div>
                        )}
                        {canManageCrolibertas && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditAccount(acc)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-white cursor-pointer"
                              title="Uredi račun"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAccount(acc)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              title="Obriši račun"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {canManageCrolibertas && (
              <form
                onSubmit={handleSaveAccount}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-blue-600" />
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingAccId
                        ? "Uredi Crolibertas račun / karticu"
                        : "Dodaj novi Crolibertas račun ili karticu"}
                    </h3>
                  </div>
                  {editingAccId && (
                    <button
                      type="button"
                      onClick={resetAccountForm}
                      className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Odustani
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Naziv računa *
                    </label>
                    <input
                      type="text"
                      value={accName}
                      onChange={(e) => setAccName(e.target.value)}
                      placeholder="npr. Flota Prepaid HAC"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Broj ESNC / ENC računa (12 zn.)
                    </label>
                    <input
                      type="text"
                      value={accNumber}
                      onChange={(e) => setAccNumber(e.target.value)}
                      placeholder="420018472910"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Model plaćanja
                    </label>
                    <select
                      value={accModel}
                      onChange={(e) =>
                        setAccModel(e.target.value as CrolibertasPaymentModel)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      {Object.entries(PAYMENT_MODEL_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Upravitelj / sustav
                    </label>
                    <select
                      value={accOperator}
                      onChange={(e) =>
                        setAccOperator(e.target.value as CrolibertasOperator)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      {Object.entries(OPERATOR_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Početni / trenutni saldo (€)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={accBalance}
                      onChange={(e) =>
                        setAccBalance(Number(e.target.value) || 0)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      ENC popust (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={50}
                      value={accDiscount}
                      onChange={(e) =>
                        setAccDiscount(Number(e.target.value) || 0)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kartica (Visa / MC / INA)
                    </label>
                    <input
                      type="text"
                      value={accCardBrand}
                      onChange={(e) => setAccCardBrand(e.target.value)}
                      placeholder="Visa Business"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Zadnje 4 znamenke kartice
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={accCardLast4}
                      onChange={(e) => setAccCardLast4(e.target.value)}
                      placeholder="4821"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Istek kartice (mjesec i godina)
                    </label>
                    <HrMonthInput
                      value={accCardExpiry}
                      onChange={setAccCardExpiry}
                      placeholder="Odaberite mjesec..."
                      allowClear
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Prag niskog salda (€)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={accThreshold}
                      onChange={(e) =>
                        setAccThreshold(Number(e.target.value) || 0)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Status računa
                    </label>
                    <select
                      value={accStatus}
                      onChange={(e) =>
                        setAccStatus(e.target.value as CrolibertasAccountStatus)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      {Object.entries(ACCOUNT_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={savingAcc}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {savingAcc
                          ? "Spremanje..."
                          : editingAccId
                          ? "Ažuriraj račun"
                          : "Spremi račun"}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: PASSAGES, CALCULATOR & TRANSACTIONS */}
      {subTab === "PASSAGES" && (
        <div className="space-y-6">
          {/* Interactive Toll Calculator + Passage Logger */}
          <form
            onSubmit={handleRecordPassage}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-blue-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Crolibertas kalkulator cestarine i evidentiranje prolaza
                  </h3>
                  <p className="text-xs text-slate-500">
                    Izračunajte cijenu po skupini vozila i popustu, umanjite
                    prepaid saldo te automatski povežite s putnim nalogom.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Inputs */}
              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Predložak hrvatske autoceste
                  </label>
                  <select
                    value={passPresetId}
                    onChange={(e) => handleSelectPreset(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {CROLIBERTAS_ROUTE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.distanceKm} km · {formatEur(p.baseCat1TollEur)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Datum prolaza
                  </label>
                  <HrDateInput
                    value={passTxDate}
                    onChange={setPassTxDate}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Polazište (grad)
                  </label>
                  <select
                    value={passOriginCity}
                    onChange={(e) => setPassOriginCity(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {CROATIAN_CITIES.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Odredište (grad)
                  </label>
                  <select
                    value={passDestCity}
                    onChange={(e) => setPassDestCity(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {CROATIAN_CITIES.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleComputeCityRoute}
                    className="w-full rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 px-3 py-2 text-xs font-semibold transition cursor-pointer"
                  >
                    Izračunaj relaciju
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prijavljeno vozilo (ESNC)
                  </label>
                  <select
                    value={passEnrollmentId}
                    onChange={(e) =>
                      handleSelectEnrollmentForPassage(e.target.value)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Ručni odabir --</option>
                    {data.enrollments.map((enr) => (
                      <option key={enr.id} value={enr.id}>
                        {enr.license_plate} ({enr.billing_mode} ·{" "}
                        {enr.vehicle_category})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Skupina vozila
                  </label>
                  <select
                    value={passCategory}
                    onChange={(e) =>
                      setPassCategory(
                        e.target.value as CrolibertasVehicleCategory
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    {Object.values(VEHICLE_CATEGORY_META).map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.shortLabel} (×{m.multiplier})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Način naplate
                  </label>
                  <select
                    value={passBillingMode}
                    onChange={(e) =>
                      setPassBillingMode(
                        e.target.value as CrolibertasBillingMode
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="ENC">ENC (s popustom)</option>
                    <option value="ALPR">ALPR (puna cijena)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Osnovna cestarina I. sk. (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={passBaseCat1}
                    onChange={(e) =>
                      setPassBaseCat1(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Autocesta / Upravitelj
                  </label>
                  <input
                    type="text"
                    value={`${passHighway} (${passOperator})`}
                    onChange={(e) => setPassHighway(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Poveži s putnim nalogom
                  </label>
                  <select
                    value={passOrderId}
                    onChange={(e) => setPassOrderId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Bez putnog naloga --</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_number} · {o.origin} – {o.destination}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3 flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={passRoundTrip}
                      onChange={(e) => setPassRoundTrip(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Povratno putovanje (×2)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={passWinterDiscount}
                      onChange={(e) => setPassWinterDiscount(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Zimski sezonski ENC popust (33,48%)</span>
                  </label>
                  {passOrderId && canManageTravelOrders && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-blue-800">
                      <input
                        type="checkbox"
                        checked={passSyncToOrder}
                        onChange={(e) => setPassSyncToOrder(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>
                        Automatski dodaj trošak CESTARINA u putni nalog
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {/* Calculation Result Box */}
              <div className="lg:col-span-4 rounded-2xl bg-slate-900 text-white p-4 flex flex-col justify-between space-y-4">
                <div className="space-y-2 text-xs">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Izračun Crolibertas cestarine
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>
                      Bruto ({passCategory}, ×{tollCalc.categoryMultiplier}
                      {passRoundTrip ? ", povratno" : ""})
                    </span>
                    <span className="font-mono">
                      {formatEur(tollCalc.grossTollEur)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-300">
                    <span>
                      Popust ({tollCalc.effectiveDiscountPct.toFixed(2)}%)
                    </span>
                    <span className="font-mono">
                      -{formatEur(tollCalc.discountAmountEur)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-white/15 flex justify-between items-baseline">
                    <span className="font-semibold">Neto za naplatu</span>
                    <span className="text-xl font-bold font-mono text-emerald-300">
                      {formatEur(tollCalc.netTollEur)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Račun:{" "}
                    {selectedPassAccount
                      ? `${selectedPassAccount.name} (${
                          selectedPassAccount.payment_model === "PREPAID"
                            ? `saldo ${formatEur(selectedPassAccount.balance_eur)}`
                            : "postpaid"
                        })`
                      : "Nije odabran"}
                  </div>
                </div>

                {canManageCrolibertas && (
                  <button
                    type="submit"
                    disabled={savingPass || tollCalc.netTollEur <= 0}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 transition cursor-pointer"
                  >
                    <Receipt className="w-4 h-4" />
                    <span>
                      {savingPass ? "Spremanje..." : "Evidentiraj prolaz"}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Transactions Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(["ALL", "PROLAZ", "NADOPLATA", "PENAL", "KOREKCIJA"] as const).map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTxTypeFilter(t)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer transition ${
                        txTypeFilter === t
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {t === "ALL" ? "Sve" : TX_TYPE_LABELS[t]}
                    </button>
                  )
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Pretraži po tablici, autocesti, nalogu..."
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs w-64"
                />
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredTransactions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white px-3 py-1.5 text-xs font-semibold transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel CSV</span>
                  <Download className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500 uppercase">
                    <th className="py-2 pr-3">Datum</th>
                    <th className="py-2 pr-3">Vrsta</th>
                    <th className="py-2 pr-3">Tablica / Račun</th>
                    <th className="py-2 pr-3">Relacija / Opis</th>
                    <th className="py-2 pr-3">Očitanje</th>
                    <th className="py-2 pr-3 text-right">Iznos</th>
                    <th className="py-2 pr-3 text-right">Saldo</th>
                    <th className="py-2 pr-3">Putni nalog</th>
                    {canManageCrolibertas && (
                      <th className="py-2 text-right">Brisanje</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-3 font-mono text-slate-700 whitespace-nowrap">
                        {formatDateHr(tx.tx_date)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            TX_BADGE_CLASS[tx.tx_type]
                          }`}
                        >
                          {TX_TYPE_LABELS[tx.tx_type]}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-mono font-semibold text-slate-900">
                          {tx.license_plate || "—"}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx.account_name || "—"}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {tx.entry_point && tx.exit_point ? (
                          <div>
                            <span className="font-medium">
                              {tx.highway ? `${tx.highway}: ` : ""}
                              {tx.entry_point} → {tx.exit_point}
                            </span>
                            {tx.distance_km > 0 && (
                              <span className="text-[11px] text-slate-400 ml-1">
                                ({tx.distance_km} km)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span>{tx.description || "—"}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        <div>
                          {DETECTION_METHOD_LABELS[tx.detection_method]}
                        </div>
                        {tx.discount_pct > 0 && (
                          <div className="text-[10px] text-emerald-700">
                            -{tx.discount_pct}% popusta
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono font-bold whitespace-nowrap ${
                          tx.tx_type === "NADOPLATA"
                            ? "text-emerald-700"
                            : "text-slate-900"
                        }`}
                      >
                        {tx.tx_type === "NADOPLATA" ? "+" : "-"}
                        {formatEur(tx.amount_eur)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-slate-600 whitespace-nowrap">
                        {tx.balance_after_eur != null
                          ? formatEur(tx.balance_after_eur)
                          : "—"}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-blue-700">
                        {tx.travel_order_number || "—"}
                      </td>
                      {canManageCrolibertas && (
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteTx(tx.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            title="Obriši transakciju"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredTransactions.length === 0 && (
                    <tr>
                      <td
                        colSpan={canManageCrolibertas ? 9 : 8}
                        className="py-8 text-center text-slate-400"
                      >
                        Nema zabilježenih Crolibertas transakcija za odabrani
                        filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
