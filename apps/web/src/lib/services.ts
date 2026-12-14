// Shapes the Services screen needs, and how to build them from the API or from sample data.
import type { ApiService } from "@xyratek/api-client";
import { otherServices, services } from "@/lib/mock-data";
import type { Offer } from "@/lib/types";

export interface ServiceCard {
  id: string;
  name: string;
  offer: Offer;
  startingAtInr: number | null;
  proof: string[];
}

export interface ServicesData {
  leadServices: ServiceCard[];
  otherServices: string[];
  /** Shown above the cards, for example when the API is offline and sample data is shown instead. */
  notice?: string;
}

export function sampleServices(notice?: string): ServicesData {
  return {
    leadServices: services.map(({ id, name, offer, startingAtInr, proof }) => ({
      id,
      name,
      offer,
      startingAtInr,
      proof,
    })),
    otherServices,
    notice,
  };
}

export function servicesFromApi(rows: ApiService[]): ServicesData {
  const leadServices: ServiceCard[] = [];
  const others: string[] = [];
  for (const row of rows) {
    if (row.isLeadOffer && row.offer) {
      leadServices.push({
        id: row.id,
        name: row.name,
        offer: row.offer,
        startingAtInr: row.startingPriceInr,
        proof: row.proofPoints,
      });
    } else {
      others.push(row.name);
    }
  }
  return { leadServices, otherServices: others };
}
