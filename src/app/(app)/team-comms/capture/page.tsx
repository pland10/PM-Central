import { requireFeature } from "@/config/features";
import { CaptureSettingsClient } from "./CaptureSettingsClient";
import { requireAccess } from "@/lib/access/access";

export const dynamic = "force-dynamic";

export default async function CaptureSettingsPage() {
  await requireAccess("teamComms");
  requireFeature("teamComms");
  return <CaptureSettingsClient />;
}
