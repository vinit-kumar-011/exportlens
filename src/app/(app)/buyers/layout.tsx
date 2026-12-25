"use client";
import { usePathname } from "next/navigation";
import { WorkflowStepper } from "@/components/ui";
import { useApi } from "@/lib/client";

const SUBROUTES = ["discover", "verification", "classification"];

/**
 * Buyers workspace shell: one compact workflow stepper across the four
 * former top-level sections (Discover, Review, Verify, Classify, Approve).
 * Buyer detail pages (/buyers/<id>) render without the stepper so the
 * profile itself stays the focus.
 */
export default function BuyersLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/buyers";
  const overview = useApi<{ totalProspects: number; pendingVerification: number; unclassified: number }>("/api/overview");

  const seg = pathname.split("/").filter(Boolean)[1] ?? "";
  const isDetail = seg !== "" && !SUBROUTES.includes(seg);
  if (isDetail) return <>{children}</>;

  const activeIndex = pathname.startsWith("/buyers/discover")
    ? 0
    : pathname === "/buyers"
      ? 1
      : pathname.startsWith("/buyers/verification")
        ? 2
        : 3;

  const steps = [
    { label: "Discover", href: "/buyers/discover", count: overview.data?.totalProspects },
    { label: "Review", href: "/buyers" },
    { label: "Verify emails", href: "/buyers/verification", count: overview.data?.pendingVerification },
    { label: "Classify", href: "/buyers/classification", count: overview.data?.unclassified },
    { label: "Approve", href: "/buyers/classification" },
  ];

  return (
    <div>
      <WorkflowStepper steps={steps} activeIndex={activeIndex} />
      {children}
    </div>
  );
}
