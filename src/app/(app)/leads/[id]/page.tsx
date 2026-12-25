import { redirect } from "next/navigation";

// Stage K: buyer profiles now live under /buyers/<id>. Old links keep working.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/buyers/${id}`);
}
