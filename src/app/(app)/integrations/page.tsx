import { redirect } from "next/navigation";

// Stage K: this section now lives inside its workspace. Deep links keep working.
export default function Page() {
  redirect("/settings?tab=integrations");
}
