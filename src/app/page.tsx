import { redirect } from "next/navigation";
import { getCurrentAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect((await getCurrentAuth()) ? "/dashboard" : "/login");
}
