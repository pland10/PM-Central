import { requireFeature } from "@/config/features";
import { TeamCommsClient } from "./TeamCommsClient";
import { requireAccess } from "@/lib/access/access";

export const dynamic = "force-dynamic";

export default async function TeamCommsPage() {
  await requireAccess("teamComms");
  requireFeature("teamComms");
  return <TeamCommsClient />;
}
