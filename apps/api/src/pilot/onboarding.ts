import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import {
  ASSIGNMENT_MODES,
  type AuthSession,
  CONVERSATION_MODES,
  type KbDocumentItem,
  PLAN_IDS,
  type TeamMember,
  type TemplateItem,
} from '@javob/shared';
import { z } from 'zod';
import { workingHoursSchema } from '../ai/working-hours';
import { emailSchema, personNameSchema } from '../auth/auth.schemas';

/**
 * Pilot onboarding (stages doc, week 6): one JSON file per pilot company describes the company, its
 * team, AI settings, templates and knowledge base. `runOnboarding` creates all of it through the
 * public REST API, so every rule of the app (validation, plan limits, audit log, indexing queue)
 * applies exactly as if the owner clicked through the screens. Running it again only adds what is
 * missing: users are matched by email, templates and documents by title.
 *
 * The example file is docs/pilot/company.example.json; how to run it: docs/pilot.md.
 */

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

const templateSpec = z
  .object({
    title: z.string().trim().min(1).max(200),
    keywords: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
    ru: z.string().trim().max(4000).optional(),
    tg: z.string().trim().max(4000).optional(),
    priority: z.number().int().min(0).max(1000).default(0),
  })
  .refine((t) => t.ru || t.tg, { message: 'Write the template in Russian or Tajik', path: ['ru'] });

const knowledgeSpec = z.union([
  z.object({
    title: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(400_000),
  }),
  z.object({ title: z.string().trim().min(1).max(200), url: z.string().url().max(2000) }),
  /** Path to a PDF, DOCX, TXT, MD, CSV or HTML file, relative to the JSON file. */
  z.object({ title: z.string().trim().min(1).max(200), file: z.string().min(1) }),
]);

export const pilotCompanySchema = z.object({
  company: z.object({
    name: z.string().trim().min(2).max(120),
    slug: z.string().trim().toLowerCase().regex(SLUG, 'Latin letters, digits and dashes, 3-40'),
    plan: z.enum(PLAN_IDS).default('pilot'),
  }),
  owner: z.object({ name: personNameSchema, email: emailSchema }),
  operators: z
    .array(
      z.object({
        name: personNameSchema,
        email: emailSchema,
        role: z.enum(['admin', 'operator']).default('operator'),
      }),
    )
    .max(20)
    .default([]),
  team: z
    .object({
      assignmentMode: z.enum(ASSIGNMENT_MODES).optional(),
      maxOpenPerOperator: z.number().int().min(1).max(200).optional(),
    })
    .optional(),
  ai: z
    .object({
      personaPrompt: z.string().max(4000).optional(),
      defaultMode: z.enum(CONVERSATION_MODES).optional(),
      confidenceThreshold: z.number().min(0.3).max(0.99).optional(),
      handoffKeywords: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
      workingHours: workingHoursSchema.optional(),
      replyDelaySec: z.number().int().min(0).max(60).optional(),
      handoffMessageRu: z.string().trim().min(1).max(1000).optional(),
      handoffMessageTg: z.string().trim().min(1).max(1000).optional(),
      offHoursMessageRu: z.string().trim().min(1).max(1000).optional(),
      offHoursMessageTg: z.string().trim().min(1).max(1000).optional(),
    })
    .optional(),
  templates: z.array(templateSpec).max(200).default([]),
  knowledge: z.array(knowledgeSpec).max(100).default([]),
});
export type PilotCompanySpec = z.infer<typeof pilotCompanySchema>;

/** Minimal HTTP client: the script uses fetch, the e2e test uses supertest. */
export interface ApiClient {
  call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH',
    path: string,
    body?: unknown,
    token?: string,
  ): Promise<{ status: number; body: T }>;
  upload<T>(
    path: string,
    file: { name: string; data: Buffer },
    fields: Record<string, string>,
    token: string,
  ): Promise<{ status: number; body: T }>;
}

export interface OnboardingResult {
  tenantId: string;
  slug: string;
  ownerCreated: boolean;
  /** Passwords generated in this run, to hand over once. Users that existed get none. */
  credentials: Array<{ name: string; email: string; role: string; password: string }>;
  created: { users: number; templates: number; documents: number };
  skipped: { users: number; templates: number; documents: number };
  /** Plan to set in the database (the API has no endpoint for it on purpose). */
  plan: string;
}

/** 16 characters from an alphabet without look-alikes (0/O, 1/l/I), easy to dictate. */
export function generatePassword(length = 16): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

export class OnboardingError extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
    readonly response: unknown,
  ) {
    super(`${step} failed: HTTP ${status} ${JSON.stringify(response)}`);
  }
}

async function expectOk<T>(step: string, res: Promise<{ status: number; body: T }>): Promise<T> {
  const r = await res;
  if (r.status < 200 || r.status >= 300) throw new OnboardingError(step, r.status, r.body);
  return r.body;
}

export interface OnboardingOptions {
  /** The company exists: sign in as its owner with this password instead of registering. */
  existingOwnerPassword?: string;
  /** Folder that relative knowledge file paths start from (the JSON file's folder). */
  baseDir?: string;
  log?: (line: string) => void;
}

export async function runOnboarding(
  spec: PilotCompanySpec,
  api: ApiClient,
  opts: OnboardingOptions = {},
): Promise<OnboardingResult> {
  const log = opts.log ?? (() => undefined);
  const credentials: OnboardingResult['credentials'] = [];
  const created = { users: 0, templates: 0, documents: 0 };
  const skipped = { users: 0, templates: 0, documents: 0 };

  let session: AuthSession;
  let ownerCreated = false;
  if (opts.existingOwnerPassword) {
    session = await expectOk(
      'login',
      api.call<AuthSession>('POST', '/api/v1/auth/login', {
        email: spec.owner.email,
        password: opts.existingOwnerPassword,
        company: spec.company.slug,
      }),
    );
    log(`Signed in to existing company ${session.tenant.slug}`);
  } else {
    const password = generatePassword();
    session = await expectOk(
      'register',
      api.call<AuthSession>('POST', '/api/v1/auth/register', {
        companyName: spec.company.name,
        slug: spec.company.slug,
        name: spec.owner.name,
        email: spec.owner.email,
        password,
      }),
    );
    ownerCreated = true;
    credentials.push({ ...spec.owner, role: 'owner', password });
    log(`Registered company ${session.tenant.slug} with owner ${spec.owner.email}`);
  }
  const token = session.accessToken;

  if (spec.ai && Object.keys(spec.ai).length > 0) {
    await expectOk('ai settings', api.call('PUT', '/api/v1/ai/settings', spec.ai, token));
    log('AI settings saved');
  }
  if (spec.team && Object.keys(spec.team).length > 0) {
    await expectOk(
      'team settings',
      api.call('PATCH', '/api/v1/company/team-settings', spec.team, token),
    );
    log('Team settings saved');
  }

  const members = await expectOk(
    'list users',
    api.call<TeamMember[]>('GET', '/api/v1/users', undefined, token),
  );
  const emails = new Set(members.map((m) => m.email.toLowerCase()));
  for (const op of spec.operators) {
    if (emails.has(op.email)) {
      skipped.users++;
      continue;
    }
    const password = generatePassword();
    await expectOk(
      `user ${op.email}`,
      api.call('POST', '/api/v1/users', { ...op, password }, token),
    );
    credentials.push({ ...op, password });
    created.users++;
  }
  log(`Users: ${created.users} created, ${skipped.users} already there`);

  const templates = await expectOk(
    'list templates',
    api.call<TemplateItem[]>('GET', '/api/v1/templates', undefined, token),
  );
  const titles = new Set(templates.map((t) => t.title.toLowerCase()));
  for (const t of spec.templates) {
    if (titles.has(t.title.toLowerCase())) {
      skipped.templates++;
      continue;
    }
    await expectOk(
      `template "${t.title}"`,
      api.call(
        'POST',
        '/api/v1/templates',
        {
          title: t.title,
          triggerKeywords: t.keywords,
          bodyRu: t.ru ?? null,
          bodyTg: t.tg ?? null,
          priority: t.priority,
        },
        token,
      ),
    );
    titles.add(t.title.toLowerCase());
    created.templates++;
  }
  log(`Templates: ${created.templates} created, ${skipped.templates} already there`);

  const docs = await expectOk(
    'list documents',
    api.call<KbDocumentItem[]>('GET', '/api/v1/knowledge/documents', undefined, token),
  );
  const docTitles = new Set(docs.map((d) => d.title.toLowerCase()));
  for (const d of spec.knowledge) {
    if (docTitles.has(d.title.toLowerCase())) {
      skipped.documents++;
      continue;
    }
    const step = `document "${d.title}"`;
    if ('text' in d) {
      await expectOk(step, api.call('POST', '/api/v1/knowledge/documents/text', d, token));
    } else if ('url' in d) {
      await expectOk(step, api.call('POST', '/api/v1/knowledge/documents/url', d, token));
    } else {
      const path = isAbsolute(d.file) ? d.file : resolve(opts.baseDir ?? '.', d.file);
      const data = await readFile(path);
      await expectOk(
        step,
        api.upload(
          '/api/v1/knowledge/documents/file',
          { name: basename(path), data },
          { title: d.title },
          token,
        ),
      );
    }
    docTitles.add(d.title.toLowerCase());
    created.documents++;
  }
  log(
    `Knowledge: ${created.documents} documents added (indexing runs in the worker), ${skipped.documents} already there`,
  );

  return {
    tenantId: session.tenant.id,
    slug: session.tenant.slug,
    ownerCreated,
    credentials,
    created,
    skipped,
    plan: spec.company.plan,
  };
}

export async function loadPilotSpec(
  path: string,
): Promise<{ spec: PilotCompanySpec; baseDir: string }> {
  const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
  const parsed = pilotCompanySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`,
    );
    throw new Error(`Invalid pilot file ${path}:\n${issues.join('\n')}`);
  }
  return { spec: parsed.data, baseDir: dirname(resolve(path)) };
}

/** ApiClient over fetch, for the CLI script. */
export function fetchClient(baseUrl: string): ApiClient {
  const root = baseUrl.replace(/\/+$/, '');
  const parse = async (res: Response) => {
    const text = await res.text();
    try {
      return text ? (JSON.parse(text) as unknown) : null;
    } catch {
      return text;
    }
  };
  return {
    async call<T>(method: string, path: string, body?: unknown, token?: string) {
      const res = await fetch(`${root}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      return { status: res.status, body: (await parse(res)) as T };
    },
    async upload<T>(
      path: string,
      file: { name: string; data: Buffer },
      fields: Record<string, string>,
      token: string,
    ) {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append('file', new Blob([new Uint8Array(file.data)]), file.name);
      const res = await fetch(`${root}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
      return { status: res.status, body: (await parse(res)) as T };
    },
  };
}
