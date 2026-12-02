import { prisma } from "@/lib/prisma";
import { resolveCategoryForSave, isNeverReimbursable } from "@/lib/transaction-categories-db";
import { isRentCategory } from "@/lib/rent-deposit";
import { unitBelongsToProperty } from "@/lib/rentvine-units";
import type { AnnotationPatch } from "@/lib/transactions-view";
import { getAccess } from "@/lib/access/access";

// Server-side checks for a transaction (or split-line) edit, shared by the
// row PATCH, the split-line PATCH and saving a split:
//   - a typed category is checked against the shared list: look-alikes save
//     under the list's spelling, new ones are added while the list is open, and
//     a locked list refuses unknown ones (admins excepted);
//   - only an existing property can be linked, and a unit always travels with
//     its property (changing the property without a unit clears the unit; a
//     unit must belong to that property).
// Mutates and returns the patch, or an error to send back.
export async function checkAnnotationPatch(
  patch: AnnotationPatch,
  user: { email?: string | null; role?: string | null } | null
): Promise<{ patch: AnnotationPatch } | { error: string; status: number }> {
  if (patch.categoryOverride) {
    const decision = await resolveCategoryForSave(patch.categoryOverride, {
      isAdmin: (await getAccess()).can("admin", "edit"), // basic-auth operator = admin
      by: user?.email ?? "operator",
    });
    if ("error" in decision) return { error: decision.error, status: 400 };
    patch.categoryOverride = decision.name;
    // A "Never reimbursable" category (Admin → Transaction categories) sets
    // Reimbursable to No whenever it's picked — even over a Yes. A Reimbursable
    // sent in the same save wins, and later edits stick until the category
    // changes again.
    if (patch.reimbursable === undefined && (await isNeverReimbursable(decision.name))) patch.reimbursable = "no";
    // Rent (a deposit to pass on) is the opposite: picking it sets Yes, with the
    // same "a Reimbursable sent in the same save wins" rule.
    if (patch.reimbursable === undefined && isRentCategory(decision.name)) patch.reimbursable = "yes";
  }

  if (patch.propertyId !== undefined && patch.unitId === undefined) patch.unitId = null;
  if (patch.unitId && !patch.propertyId) return { error: "Pick a property from the list.", status: 400 };
  if (patch.propertyId) {
    const exists = await prisma.property.findFirst({ where: { externalId: patch.propertyId }, select: { id: true } });
    if (!exists) return { error: "Pick a property from the list.", status: 400 };
    if (patch.unitId && !(await unitBelongsToProperty(prisma, patch.unitId, patch.propertyId))) {
      return { error: "That unit isn't part of the property — pick from the list.", status: 400 };
    }
  }
  return { patch };
}
