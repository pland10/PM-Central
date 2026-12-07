import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireFeature } from "@/config/features";
import { getInspectionDetail } from "@/lib/inspections/db";
import { buildWorkOrderDescription } from "@/lib/inspections/work-order-text";
import {
  statusTone,
  needsAttention,
  isNotApplicable,
  formatInspectionDate,
  parseSpecialInstructions,
} from "@/lib/inspections/types";
import { isMoveInType } from "@/lib/inspections/move-in-template";
import { InspectionActions } from "../InspectionActions";
import { CompleteAndSend } from "../CompleteAndSend";
import { ResolveActions } from "../ResolveActions";
import { MoveInDetailBody } from "../MoveInDetailBody";
import { PhotoGallery } from "../PhotoGallery";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { requireAccess, getAccess, getDataView } from "@/lib/access/access";
import { inspectionOwners, listSummarySends, type OwnerRecipient, type SummarySend } from "@/lib/inspections/owner-email";

export const dynamic = "force-dynamic";

const TONE_STYLES: Record<string, string> = {
  good: "bg-emerald-100 text-emerald-700",
  warn: "bg-amber-100 text-amber-700",
  bad: "bg-red-100 text-red-700",
  neutral: "bg-slate-100 text-slate-600",
};

export default async function InspectionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAccess("inspections");
  requireFeature("inspections");
  const { id } = await params;
  const inspectionId = Number(id);
  if (!Number.isFinite(inspectionId)) notFound();

  const detail = await getInspectionDetail(inspectionId);
  if (!detail) notFound();
  const { property, checklist, photos, workItems } = detail;
  // Admin → Access: move-in tenant names only for people allowed to see them.
  const view = await getDataView();
  const insp =
    view.tenantNames || !detail.inspection.meta
      ? detail.inspection
      : { ...detail.inspection, meta: { ...detail.inspection.meta, tenantNames: undefined, tenantSigName: undefined } };

  // Photos can be deleted by an admin or by the inspection's owner (its creator).
  const me = await getCurrentUser();
  const access = await getAccess();
  const canDeletePhotos = access.can("actions.delete", "edit") || (!!me?.id && me.id === insp.created_by_user_id);

  // Send to owner: only for people with that permission (null hides it).
  const owners: OwnerRecipient[] | null = access.can("actions.ownerInspectionEmail", "edit")
    ? await inspectionOwners(insp.property_id).catch(() => [])
    : null;
  // What's been sent; owner addresses only for people who may see owner contact.
  const sends: SummarySend[] = (await listSummarySends(insp.id).catch(() => [])).map((x) =>
    x.kind === "owner" && !view.ownerContact && owners === null ? { ...x, recipients: [] } : x,
  );

  // "Needs attention" follow-up: whether it can become a Rentvine work order
  // (property must be linked) and the prefilled work-order description.
  const moveIn = isMoveInType(insp.inspection_type);
  const flagged = needsAttention(insp.overall_status);
  const rvProp =
    flagged && insp.property_id != null
      ? await prisma.inspectProperty.findUnique({
          where: { id: insp.property_id },
          select: { rv_id: true },
        })
      : null;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/inspections" className="text-sm text-slate-500 hover:text-brand-600">
        ← All inspections
      </Link>

      <div className="mt-2 flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold text-ink">
              {property?.name || "Inspection"}
            </h1>
            {moveIn && (
              <span className="rounded bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700">
                Move-in
              </span>
            )}
          </div>
          {property?.address && <p className="text-sm text-slate-500">{property.address}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          {insp.overall_status && (
            <span
              className={`inline-flex rounded px-2 py-0.5 text-xs font-medium capitalize ${
                TONE_STYLES[statusTone(insp.overall_status)]
              }`}
            >
              {insp.overall_status}
            </span>
          )}
          <InspectionActions id={insp.id} />
          <CompleteAndSend
            id={insp.id}
            photos={photos.map((p) => ({ id: p.id, url: p.url, original_name: p.original_name }))}
            sentAt={insp.summary_sent_at}
            ownerMessage={insp.owner_message}
            savedPhotoIds={insp.summary_photo_ids}
            owners={owners}
            sends={sends}
          />
        </div>
      </div>

      {flagged && (
        <ResolveActions
          id={insp.id}
          resolution={{
            status: insp.resolution_status ?? null,
            note: insp.resolution_note ?? null,
            resolvedAt: insp.resolved_at ?? null,
            workOrderRef: insp.work_order_ref ?? null,
          }}
          defaultDescription={buildWorkOrderDescription(detail)}
          hasRentvineProperty={Boolean(rvProp?.rv_id)}
        />
      )}

      {moveIn && <MoveInDetailBody inspection={insp} checklist={checklist} photos={photos} />}

      {!moveIn && (
      <div className="mt-4 grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-4">
        <Field label="Date" value={formatInspectionDate(insp.inspection_date)} />
        <Field label="Time" value={insp.inspection_time || "—"} />
        <Field label="Inspector" value={insp.inspector_name || "—"} />
        <Field label="Reason" value={insp.inspection_reason || "—"} />
      </div>
      )}

      {!moveIn && (() => {
        const si = parseSpecialInstructions(insp.special_instructions);
        if (si.states.length) {
          return (
            <Section title="Special instructions">
              <ul className="space-y-1.5">
                {si.states.map((st) => (
                  <li key={st.id} className="flex items-center gap-2 text-sm">
                    <span className={st.checked ? "text-emerald-600" : "text-slate-300"}>
                      {st.checked ? "✓" : "○"}
                    </span>
                    <span className="text-slate-700">{st.name}</span>
                  </li>
                ))}
              </ul>
            </Section>
          );
        }
        if (si.text) {
          return (
            <Section title="Special instructions">
              <p className="whitespace-pre-line text-sm text-slate-700">{si.text}</p>
            </Section>
          );
        }
        return null;
      })()}

      {insp.notes && (
        <Section title="Notes">
          <p className="whitespace-pre-line text-sm text-slate-700">{insp.notes}</p>
        </Section>
      )}

      {!moveIn && checklist.length > 0 && (
        <Section title="Checklist">
          <ul className="divide-y divide-slate-100">
            {checklist.map((c) => {
              const na = isNotApplicable(c.status);
              return (
              <li key={c.id} className="flex items-start gap-3 py-2 text-sm">
                <span className={na ? "text-slate-400" : c.checked ? "text-emerald-600" : "text-slate-300"}>
                  {na ? "–" : c.checked ? "✓" : "○"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-slate-800">{c.item_label || c.item_key}</div>
                  {c.issue_notes && <div className="text-xs text-slate-500">{c.issue_notes}</div>}
                </div>
                {c.status && (
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${
                      na ? "bg-slate-100 text-slate-500" : TONE_STYLES[statusTone(c.status)]
                    }`}
                  >
                    {c.status}
                  </span>
                )}
              </li>
              );
            })}
          </ul>
        </Section>
      )}

      {!moveIn && workItems.length > 0 && (
        <Section title="Work items">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="pb-2 font-medium">Service</th>
                <th className="pb-2 text-right font-medium">Qty</th>
                <th className="pb-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {workItems.map((w) => (
                <tr key={w.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 text-slate-800">{w.service_name || "—"}</td>
                  <td className="py-2 text-right text-slate-600">{w.quantity ?? 1}</td>
                  <td className="py-2 text-slate-600">{w.notes || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title={`Photos${photos.length ? ` (${photos.length})` : ""}`}>
        <PhotoGallery
          inspectionId={insp.id}
          photos={photos.map((p) => ({ id: p.id, url: p.url, original_name: p.original_name }))}
          canDelete={canDeletePhotos}
        />
      </Section>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-slate-800">{value}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
      {children}
    </div>
  );
}
