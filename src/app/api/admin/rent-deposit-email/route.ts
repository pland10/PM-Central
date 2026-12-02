import { NextRequest, NextResponse } from "next/server";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { listStaff } from "@/lib/staff";
import { cleanRecipientList } from "@/lib/rent-deposit";
import { getRentDepositRecipients, saveRentDepositRecipients } from "@/lib/rent-deposit-db";

// Admin → Rent deposit email: who is emailed when a Bank Transactions deposit is
// categorized Rent (see src/lib/rent-deposit.ts). Picked from the people who log
// into PM Central — never a typed address.
//   GET → { staff, recipients }      PUT { recipients: string[] } → { recipients }
export const dynamic = "force-dynamic";

export async function GET() {
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const [staff, recipients] = await Promise.all([listStaff(), getRentDepositRecipients()]);
  return NextResponse.json({ staff, recipients });
}

export async function PUT(req: NextRequest) {
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const body = (await req.json().catch(() => ({}))) as { recipients?: unknown };
  const clean = cleanRecipientList(body.recipients, await listStaff());
  const user = await getCurrentUser();
  const recipients = await saveRentDepositRecipients(clean, user?.email ?? "admin");
  return NextResponse.json({ recipients });
}
