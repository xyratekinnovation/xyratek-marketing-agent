import { BadRequestException, Body, Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "@xyratek/config/env";
import { type Database, recordAudit, schema, type Transaction, withWorkspace } from "@xyratek/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { AuthGuard, type Caller, CurrentCaller, Roles } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";
import { parseBody } from "../common/validate.js";
import { DB } from "../database/database.module.js";
import { parseCsv } from "./csv.js";
import {
  type Existing,
  FIELD_LABELS,
  FIELDS,
  type ImportPlan,
  type Mapping,
  planImport,
  ROW_LIMIT,
  suggestMapping,
} from "./plan.js";

const COUNTRIES = ["IN", "AE", "GB"] as const;

class MappingDto {
  @ApiPropertyOptional({ type: Number, nullable: true }) name?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) website?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) country?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) city?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) category?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) platform?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) contactName?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) contactTitle?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) contactEmail?: number | null;
}

class ImportBody {
  @ApiProperty({ example: "trade-fair-dec.csv" }) fileName: string;
  @ApiProperty({ description: "The file's text. Up to 5,000 rows." }) csv: string;
  @ApiProperty({ description: "Where the list came from, in words. Saved with every contact for data requests." })
  sourceNote: string;
  @ApiPropertyOptional({ type: MappingDto, description: "Column per field. Left out: guessed from the headers." })
  mapping?: MappingDto;
  @ApiPropertyOptional({ enum: COUNTRIES, nullable: true }) defaultCountry?: (typeof COUNTRIES)[number] | null;
  @ApiPropertyOptional({ description: "UK contacts work for limited companies (corporate subscribers)." })
  ukCorporate?: boolean;
}

class FieldDto {
  @ApiProperty({ enum: FIELDS }) field: (typeof FIELDS)[number];
  @ApiProperty() label: string;
  @ApiProperty() required: boolean;
}

class SummaryDto {
  @ApiProperty() rows: number;
  @ApiProperty() newBrands: number;
  @ApiProperty() existingBrands: number;
  @ApiProperty() skipped: number;
  @ApiProperty() newContacts: number;
  @ApiProperty({ description: "UK contacts saved but blocked until consent is recorded." }) blockedContacts: number;
}

class RowResultDto {
  @ApiProperty() row: number;
  @ApiProperty({ enum: ["new", "existing", "merged", "skipped"] }) status: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) domain: string | null;
  @ApiPropertyOptional({ enum: COUNTRIES }) country?: string;
  @ApiPropertyOptional({ description: "Why the row was skipped." }) reason?: string;
  @ApiPropertyOptional({ description: "Anything to know about the row's contact." }) note?: string;
}

class PreviewResponse {
  @ApiProperty({ type: [String] }) headers: string[];
  @ApiProperty({ type: MappingDto }) mapping: MappingDto;
  @ApiProperty({ type: [FieldDto] }) fields: FieldDto[];
  @ApiProperty({
    type: "array",
    items: { type: "array", items: { type: "string" } },
    description: "The first three rows, to help choose columns.",
  })
  sample: string[][];
  @ApiProperty({ type: SummaryDto }) summary: SummaryDto;
  @ApiProperty({ type: [RowResultDto], description: "Skipped rows first, then rows with notes, up to 200." })
  rows: RowResultDto[];
}

class ImportResponse {
  @ApiProperty({ type: SummaryDto }) summary: SummaryDto;
  @ApiProperty({ description: "Blank fields filled on brands already in the workspace." }) updatedBrands: number;
}

const mappingSchema = z
  .strictObject(Object.fromEntries(FIELDS.map((f) => [f, z.number().int().min(0).max(200).nullable()])))
  .partial();

const bodySchema = z.strictObject({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .transform((n) => n.replace(/[^\w .()-]/g, "_")),
  csv: z.string().min(1, "the file is empty").max(4_000_000, "the file is larger than 4 MB"),
  sourceNote: z.string().trim().min(3, "say where this list came from").max(300),
  mapping: mappingSchema.optional(),
  defaultCountry: z.enum(COUNTRIES).nullable().default(null),
  ukCorporate: z.boolean().default(false),
});
type Input = z.infer<typeof bodySchema>;

const EDITORS = ["admin", "growth_manager"] as const;

/**
 * Lead imports from a CSV file. Preview shows exactly what an import would do without saving anything;
 * import does it. Brands are matched by website; existing brands only get blank fields filled.
 */
@ApiTags("imports")
@Controller("v1/imports")
@UseGuards(AuthGuard)
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
export class ImportsController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Post("preview")
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "previewImport", summary: "What importing this file would do; saves nothing" })
  @ApiBody({ type: ImportBody })
  @ApiOkResponse({ type: PreviewResponse })
  async preview(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<PreviewResponse> {
    const input = parseBody(bodySchema, body);
    const { table, mapping } = read(input);
    const plan = await withWorkspace(this.db, caller.workspaceId, (tx) => makePlan(tx, input, table, mapping));
    // Skipped rows first, then rows with something to know, then the rest.
    const rank = (r: (typeof plan.rows)[number]) => (r.status === "skipped" ? 0 : "note" in r ? 1 : 2);
    const ordered = [...plan.rows].sort((x, y) => rank(x) - rank(y) || x.row - y.row);
    return {
      headers: table.headers,
      mapping,
      fields: FIELDS.map((f) => ({ field: f, label: FIELD_LABELS[f], required: f === "website" || f === "name" })),
      sample: table.rows.slice(0, 3),
      summary: plan.summary,
      rows: ordered.slice(0, 200),
    };
  }

  @Post()
  @HttpCode(200)
  @Roles(...EDITORS)
  @ApiOperation({ operationId: "runImport", summary: "Import the file: add new brands and contacts, fill blanks" })
  @ApiBody({ type: ImportBody })
  @ApiOkResponse({ type: ImportResponse })
  async run(@CurrentCaller() caller: Caller, @Body() body: unknown): Promise<ImportResponse> {
    const input = parseBody(bodySchema, body);
    const { table, mapping } = read(input);
    return withWorkspace(this.db, caller.workspaceId, async (tx) => {
      // One import at a time per workspace, so two people importing the same file cannot race.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`import:${caller.workspaceId}`}))`);
      const plan = await makePlan(tx, input, table, mapping);
      if (!plan.companies.length) throw new BadRequestException("Nothing to import: every row was skipped.");
      const source = `csv:${input.fileName}`;
      const today = new Date().toISOString().slice(0, 10);
      const basisNote = `Imported from ${input.fileName} on ${today}. Source: ${input.sourceNote}`;
      let updatedBrands = 0;

      for (const batch of chunks(plan.companies, 500)) {
        const fresh = batch.filter((c) => !c.exists);
        const inserted = fresh.length
          ? await tx
              .insert(schema.companies)
              .values(
                fresh.map((c) => ({
                  workspaceId: caller.workspaceId,
                  name: c.name,
                  domain: c.domain,
                  country: c.country,
                  city: c.city,
                  category: c.category,
                  platform: c.platform,
                  source,
                })),
              )
              .returning({ id: schema.companies.id, domain: schema.companies.domain })
          : [];
        if (inserted.length) {
          await tx.insert(schema.leads).values(
            inserted.map((c) => ({
              workspaceId: caller.workspaceId,
              companyId: c.id,
              status: "discovered" as const,
            })),
          );
        }

        const existing = batch.filter((c) => c.exists);
        const existingRows = existing.length
          ? await tx
              .select({
                id: schema.companies.id,
                domain: schema.companies.domain,
                city: schema.companies.city,
                category: schema.companies.category,
                platform: schema.companies.platform,
              })
              .from(schema.companies)
              .where(
                inArray(
                  schema.companies.domain,
                  existing.map((c) => c.domain),
                ),
              )
          : [];
        for (const row of existingRows) {
          const planned = existing.find((c) => c.domain === row.domain.toLowerCase())!;
          const fill = {
            ...(row.city == null && planned.city ? { city: planned.city } : {}),
            ...(row.category == null && planned.category ? { category: planned.category } : {}),
            ...(row.platform === "unknown" && planned.platform !== "unknown" ? { platform: planned.platform } : {}),
          };
          if (Object.keys(fill).length) {
            await tx
              .update(schema.companies)
              .set({ ...fill, updatedAt: new Date() })
              .where(eq(schema.companies.id, row.id));
            updatedBrands++;
          }
        }

        const idByDomain = new Map([...inserted, ...existingRows].map((c) => [c.domain.toLowerCase(), c.id]));
        // Contacts without an email cannot be matched by email: skip one whose name the brand already has.
        const namesOnFile = existingRows.length
          ? await tx
              .select({ companyId: schema.contacts.companyId, name: schema.contacts.name })
              .from(schema.contacts)
              .where(
                inArray(
                  schema.contacts.companyId,
                  existingRows.map((r) => r.id),
                ),
              )
          : [];
        const known = new Set(namesOnFile.map((n) => `${n.companyId}:${n.name.toLowerCase()}`));
        const contacts = batch.flatMap((c) =>
          c.contacts
            .filter((p) => p.email || !known.has(`${idByDomain.get(c.domain)}:${p.name.toLowerCase()}`))
            .map((p) => ({
              workspaceId: caller.workspaceId,
              companyId: idByDomain.get(c.domain)!,
              name: p.name,
              title: p.title,
              email: p.email,
              lawfulBasis: p.lawfulBasis,
              basisNote,
              source,
            })),
        );
        if (contacts.length) await tx.insert(schema.contacts).values(contacts).onConflictDoNothing();
      }

      await recordAudit(tx, {
        workspaceId: caller.workspaceId,
        actorType: "user",
        actorId: caller.userId,
        action: "leads.imported",
        entityType: "import",
        // Counts and the file name only: never rows, names or emails.
        data: { file: input.fileName, ...plan.summary, updatedBrands },
      });
      return { summary: plan.summary, updatedBrands };
    });
  }
}

function read(input: Input) {
  const table = parseCsv(input.csv);
  if (!table.headers.length) throw new BadRequestException("The file has no header row.");
  if (!table.rows.length) throw new BadRequestException("The file has headers but no rows.");
  if (table.rows.length > ROW_LIMIT) {
    throw new BadRequestException(
      `The file has ${table.rows.length} rows; split it into files of ${ROW_LIMIT} or fewer.`,
    );
  }
  const suggested = suggestMapping(table.headers);
  const mapping: Mapping = input.mapping
    ? (Object.fromEntries(FIELDS.map((f) => [f, input.mapping![f] ?? null])) as Mapping)
    : suggested;
  for (const f of FIELDS) {
    if (mapping[f] != null && mapping[f]! >= table.headers.length)
      throw new BadRequestException(`${f}: no such column.`);
  }
  if (mapping.website == null) throw new BadRequestException("Choose which column holds the website.");
  if (mapping.name == null) throw new BadRequestException("Choose which column holds the brand name.");
  return { table, mapping };
}

/** Loads what already exists for the domains and emails in the file, then plans. */
async function makePlan(
  tx: Transaction,
  input: Input,
  table: ReturnType<typeof parseCsv>,
  mapping: Mapping,
): Promise<ImportPlan> {
  // A first pass with nothing known finds every domain and email the file mentions.
  const empty: Existing = {
    domains: new Set(),
    emails: new Set(),
    suppressedDomains: new Set(),
    suppressedEmails: new Set(),
  };
  const options = { defaultCountry: input.defaultCountry, ukCorporate: input.ukCorporate };
  const first = planImport(table, mapping, options, empty);
  const domains = first.companies.map((c) => c.domain);
  const emails = first.companies.flatMap((c) => c.contacts.map((p) => p.email)).filter((e): e is string => Boolean(e));
  const existing: Existing = { ...empty };
  for (const part of chunks(domains, 1000)) {
    const known = await tx
      .select({ d: schema.companies.domain })
      .from(schema.companies)
      .where(inArray(schema.companies.domain, part));
    known.forEach((k) => existing.domains.add(k.d.toLowerCase()));
    const blocked = await tx
      .select({ v: schema.suppressions.value })
      .from(schema.suppressions)
      .where(and(eq(schema.suppressions.kind, "domain"), inArray(schema.suppressions.value, part)));
    blocked.forEach((b) => existing.suppressedDomains.add(b.v.toLowerCase()));
  }
  for (const part of chunks(emails, 1000)) {
    const known = await tx
      .select({ e: schema.contacts.email })
      .from(schema.contacts)
      .where(inArray(schema.contacts.email, part));
    known.forEach((k) => k.e && existing.emails.add(k.e.toLowerCase()));
    const blocked = await tx
      .select({ v: schema.suppressions.value })
      .from(schema.suppressions)
      .where(and(eq(schema.suppressions.kind, "email"), inArray(schema.suppressions.value, part)));
    blocked.forEach((b) => existing.suppressedEmails.add(b.v.toLowerCase()));
  }
  return planImport(table, mapping, options, existing);
}

function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
