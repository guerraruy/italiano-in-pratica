import type { Client } from "pg";
export function insertSecurityContent(db: Client): Promise<{
  quiz: string; edition: string; revision: string; draft: string; slug: string;
  markers: { accepted: string; explanation: string; unpublished: string; admin: string; option: string };
  privateMarkers: string[];
}>;
