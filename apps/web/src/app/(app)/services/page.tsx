import { ServicesView } from "@/components/services-view";
import { loadServices } from "@/lib/api";

// Read from the API on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Services() {
  return <ServicesView {...await loadServices()} />;
}
