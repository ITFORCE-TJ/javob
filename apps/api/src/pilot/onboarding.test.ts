import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ApiClient,
  generatePassword,
  loadPilotSpec,
  pilotCompanySchema,
  runOnboarding,
} from './onboarding';

const EXAMPLE = resolve(__dirname, '../../../../docs/pilot/company.example.json');

/** In-memory API: records calls, keeps users/templates/documents so a second run can skip them. */
function fakeApi() {
  const calls: string[] = [];
  const users = [{ email: 'owner@example.tj' }];
  const templates: Array<{ title: string }> = [];
  const documents: Array<{ title: string }> = [];
  const session = {
    accessToken: 'token',
    tenant: { id: '01940000-0000-7000-8000-000000000001', name: 'X', slug: 'pilot-example-shop' },
  };
  const api: ApiClient = {
    call<T>(method: string, path: string, body?: unknown) {
      calls.push(`${method} ${path}`);
      const ok = (b: unknown, status = 200) => Promise.resolve({ status, body: b as T });
      const data = body as Record<string, string>;
      if (path === '/api/v1/auth/register' || path === '/api/v1/auth/login') return ok(session);
      if (method === 'GET' && path === '/api/v1/users') return ok(users);
      if (method === 'GET' && path === '/api/v1/templates') return ok(templates);
      if (method === 'GET' && path === '/api/v1/knowledge/documents') return ok(documents);
      if (path === '/api/v1/users') users.push({ email: data.email! });
      if (path === '/api/v1/templates') templates.push({ title: data.title! });
      if (path.startsWith('/api/v1/knowledge/documents/')) documents.push({ title: data.title! });
      return ok({}, 201);
    },
    upload<T>(path: string, file: { name: string }, fields: Record<string, string>) {
      calls.push(`UPLOAD ${path} ${file.name}`);
      documents.push({ title: fields.title! });
      return Promise.resolve({ status: 201, body: {} as T });
    },
  };
  return { api, calls };
}

describe('pilot onboarding', () => {
  it('parses the example file with defaults', async () => {
    const { spec, baseDir } = await loadPilotSpec(EXAMPLE);
    expect(spec.company.plan).toBe('pilot');
    expect(spec.operators).toHaveLength(2);
    expect(spec.templates[1]!.priority).toBe(10);
    expect(baseDir.endsWith('docs/pilot')).toBe(true);
  });

  it('rejects a template without text and a bad slug', () => {
    const r = pilotCompanySchema.safeParse({
      company: { name: 'Компания', slug: 'Bad Slug' },
      owner: { name: 'A', email: 'a@example.tj' },
      templates: [{ title: 'Пусто' }],
    });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(paths).toContain('company.slug');
    expect(paths).toContain('templates.0.ru');
  });

  it('generates passwords without look-alike characters', () => {
    const p = generatePassword();
    expect(p).toHaveLength(16);
    expect(p).not.toMatch(/[0O1lI]/);
    expect(generatePassword()).not.toBe(p);
  });

  it('creates everything once and skips it on the second run', async () => {
    const { spec, baseDir } = await loadPilotSpec(EXAMPLE);
    const { api, calls } = fakeApi();
    const first = await runOnboarding(spec, api, { baseDir });
    expect(first.ownerCreated).toBe(true);
    expect(first.credentials.map((c) => c.role)).toEqual(['owner', 'operator', 'admin']);
    expect(first.created).toEqual({ users: 2, templates: 2, documents: 2 });
    expect(calls).toContain('PUT /api/v1/ai/settings');
    expect(calls).toContain('PATCH /api/v1/company/team-settings');
    expect(calls).toContain('UPLOAD /api/v1/knowledge/documents/file price-list.example.csv');

    const second = await runOnboarding(spec, api, { baseDir, existingOwnerPassword: 'x' });
    expect(second.ownerCreated).toBe(false);
    expect(second.credentials).toEqual([]);
    expect(second.created).toEqual({ users: 0, templates: 0, documents: 0 });
    expect(second.skipped).toEqual({ users: 2, templates: 2, documents: 2 });
  });
});
