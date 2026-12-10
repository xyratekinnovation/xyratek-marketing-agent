import { notFound } from "next/navigation";
import { Company360 } from "@/components/company-360";
import { companies } from "@/lib/mock-data";

export function generateStaticParams() {
  return companies.map((c) => ({ id: c.id }));
}

export default async function Company360Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!companies.some((x) => x.id === id)) notFound();
  return <Company360 id={id} />;
}
