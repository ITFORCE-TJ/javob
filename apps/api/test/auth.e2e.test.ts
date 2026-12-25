import { type INestApplication } from '@nestjs/common';
import { type AuthSession, type TeamMember } from '@javob/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, createTestApp, deleteTenants, PASSWORD, registerCompany, uniq } from './helpers';

describe('Auth and team (e2e)', () => {
  let app: INestApplication;
  const tenants: string[] = [];
  const http = () => request(app.getHttpServer());

  function login(body: Record<string, unknown>) {
    return http().post('/api/v1/auth/login').send(body);
  }

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await deleteTenants(app, tenants);
    await app?.close();
  });

  describe('register', () => {
    it('creates the company, its owner and AI settings, and signs in', async () => {
      const email = `${uniq()}@Example.TEST`;
      const res = await http()
        .post('/api/v1/auth/register')
        .send({ companyName: 'Бахор Мебель', name: 'Фарид', email, password: PASSWORD })
        .expect(201);
      const session = res.body as AuthSession;
      tenants.push(session.tenant.id);
      expect(session.tenant.slug).toMatch(/^bakhor-mebel/);
      expect(session.user).toMatchObject({ role: 'owner', email: email.toLowerCase() });
      expect(session.accessToken).toBeTruthy();
      expect(session.refreshToken).toBeTruthy();

      const me = await http().get('/api/v1/auth/me').set(bearer(session)).expect(200);
      expect(me.body.tenant.id).toBe(session.tenant.id);

      const prisma = app.get(PrismaService);
      const settings = await prisma.withTenant(session.tenant.id, (tx) =>
        tx.aiSettings.findUnique({ where: { tenantId: session.tenant.id } }),
      );
      expect(settings?.confidenceThreshold).toBe(0.7);
    });

    it('a second company with the same name gets a free address', async () => {
      const a = await http()
        .post('/api/v1/auth/register')
        .send({
          companyName: 'Бахор Мебель',
          name: 'Б',
          email: `${uniq()}@e.test`,
          password: PASSWORD,
        })
        .expect(201);
      tenants.push(a.body.tenant.id);
      expect(a.body.tenant.slug).toMatch(/^bakhor-mebel-[0-9a-f]{4}$/);
    });

    it('rejects a taken explicit slug with 409', async () => {
      const first = await registerCompany(app);
      tenants.push(first.tenant.id);
      const res = await http()
        .post('/api/v1/auth/register')
        .send({
          companyName: 'Икс',
          slug: first.tenant.slug,
          name: 'X',
          email: `${uniq()}@e.test`,
          password: PASSWORD,
        })
        .expect(409);
      expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: { field: 'slug' } });
    });

    it('validates input', async () => {
      const res = await http()
        .post('/api/v1/auth/register')
        .send({ companyName: 'X', name: '', email: 'nope', password: 'short' })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.error.details.fields).sort()).toEqual(
        ['companyName', 'email', 'name', 'password'].sort(),
      );
    });
  });

  describe('login, refresh, logout', () => {
    let owner: AuthSession;
    let email: string;

    beforeAll(async () => {
      owner = await registerCompany(app);
      tenants.push(owner.tenant.id);
      email = owner.user.email;
    });

    it('rejects a wrong password and unknown email the same way', async () => {
      const wrong = await login({ email, password: 'wrong-password' }).expect(401);
      const unknown = await login({ email: `${uniq()}@e.test`, password: PASSWORD }).expect(401);
      expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(unknown.body.error).toEqual(wrong.body.error);
    });

    it('logs in case-insensitively by email', async () => {
      const res = await login({ email: email.toUpperCase(), password: PASSWORD }).expect(200);
      expect(res.body.tenant.id).toBe(owner.tenant.id);
    });

    it('asks to choose the company when the email works in two', async () => {
      const other = await registerCompany(app, { email });
      tenants.push(other.tenant.id);
      const res = await login({ email, password: PASSWORD }).expect(409);
      expect(res.body.error.code).toBe('COMPANY_REQUIRED');
      expect(res.body.error.details.companies.map((c: { slug: string }) => c.slug).sort()).toEqual(
        [owner.tenant.slug, other.tenant.slug].sort(),
      );
      const chosen = await login({ email, password: PASSWORD, company: other.tenant.slug }).expect(
        200,
      );
      expect(chosen.body.tenant.id).toBe(other.tenant.id);
    });

    it('rotates refresh tokens, with a short leeway for parallel refreshes', async () => {
      const first = (
        await login({ email, password: PASSWORD, company: owner.tenant.slug }).expect(200)
      ).body as AuthSession;
      const second = (
        await http()
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body as AuthSession;
      expect(second.refreshToken).not.toBe(first.refreshToken);
      await http().get('/api/v1/auth/me').set(bearer(second)).expect(200);
      // Parallel refreshes from the web app: a just-rotated token works again for a few seconds.
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(200);
    });

    it('a stolen (reused) refresh token ends all sessions of the user', async () => {
      const prisma = app.get(PrismaService);
      const first = (
        await login({ email, password: PASSWORD, company: owner.tenant.slug }).expect(200)
      ).body as AuthSession;
      const second = (
        await http()
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body as AuthSession;
      // Pretend the first token was revoked a minute ago (past the concurrent-refresh grace).
      await prisma.withTenant(owner.tenant.id, (tx) =>
        tx.refreshToken.updateMany({
          where: { tenantId: owner.tenant.id, userId: owner.user.id, revokedAt: { not: null } },
          data: { revokedAt: new Date(Date.now() - 60_000) },
        }),
      );
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: second.refreshToken })
        .expect(401);
    });

    it('logout revokes the refresh token', async () => {
      const s = (await login({ email, password: PASSWORD, company: owner.tenant.slug }).expect(200))
        .body as AuthSession;
      await http().post('/api/v1/auth/logout').send({ refreshToken: s.refreshToken }).expect(204);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
    });

    it('protects routes without or with a bad access token', async () => {
      await http().get('/api/v1/auth/me').expect(401);
      await http().get('/api/v1/auth/me').set('Authorization', 'Bearer garbage').expect(401);
      // A refresh token is not an access token.
      await http()
        .get('/api/v1/auth/me')
        .set(bearer({ accessToken: owner.refreshToken }))
        .expect(401);
    });

    it('change-password needs the current one and signs other sessions out', async () => {
      const s = (await login({ email, password: PASSWORD, company: owner.tenant.slug }).expect(200))
        .body as AuthSession;
      await http()
        .post('/api/v1/auth/change-password')
        .set(bearer(s))
        .send({ currentPassword: 'wrong-one', newPassword: 'Another-pass-1' })
        .expect(400);
      await http()
        .post('/api/v1/auth/change-password')
        .set(bearer(s))
        .send({ currentPassword: PASSWORD, newPassword: 'Another-pass-1' })
        .expect(204);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
      await login({ email, password: 'Another-pass-1', company: owner.tenant.slug }).expect(200);
    });

    it('limits failed logins (429 after 10 tries)', async () => {
      const target = `${uniq()}@e.test`;
      for (let i = 0; i < 10; i++) await login({ email: target, password: 'x' }).expect(401);
      const res = await login({ email: target, password: 'x' }).expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    });
  });

  describe('team and roles', () => {
    let owner: AuthSession;
    let admin: AuthSession;
    let operator: AuthSession;
    let adminId: string;
    let operatorId: string;

    async function addUser(by: AuthSession, role: string, expectStatus = 201) {
      return http()
        .post('/api/v1/users')
        .set(bearer(by))
        .send({ name: `${role} user`, email: `${uniq(role)}@e.test`, role, password: PASSWORD })
        .expect(expectStatus);
    }

    async function signIn(email: string): Promise<AuthSession> {
      return (await login({ email, password: PASSWORD }).expect(200)).body as AuthSession;
    }

    beforeAll(async () => {
      owner = await registerCompany(app);
      tenants.push(owner.tenant.id);
      const a = (await addUser(owner, 'admin')).body as TeamMember;
      const o = (await addUser(owner, 'operator')).body as TeamMember;
      adminId = a.id;
      operatorId = o.id;
      admin = await signIn(a.email);
      operator = await signIn(o.email);
    });

    it('everyone in the company can list the team', async () => {
      const res = await http().get('/api/v1/users').set(bearer(operator)).expect(200);
      expect((res.body as TeamMember[]).map((u) => u.role).sort()).toEqual([
        'admin',
        'operator',
        'owner',
      ]);
      expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    });

    it('operators cannot add users; admins add only operators', async () => {
      await addUser(operator, 'operator', 403);
      await addUser(admin, 'admin', 403);
      await addUser(admin, 'operator', 201);
    });

    it('duplicate email in the same company is a 409', async () => {
      await http()
        .post('/api/v1/users')
        .set(bearer(owner))
        .send({ name: 'Dup', email: admin.user.email, role: 'operator', password: PASSWORD })
        .expect(409);
    });

    it('admins cannot change or remove the owner or other admins', async () => {
      await http()
        .patch(`/api/v1/users/${owner.user.id}`)
        .set(bearer(admin))
        .send({ name: 'X' })
        .expect(403);
      await http().delete(`/api/v1/users/${owner.user.id}`).set(bearer(admin)).expect(403);
      await http()
        .patch(`/api/v1/users/${operatorId}`)
        .set(bearer(admin))
        .send({ role: 'admin' })
        .expect(403);
    });

    it('anyone can rename themselves, but not change their own role', async () => {
      await http()
        .patch(`/api/v1/users/${operatorId}`)
        .set(bearer(operator))
        .send({ name: 'Нигина' })
        .expect(200);
      await http()
        .patch(`/api/v1/users/${operatorId}`)
        .set(bearer(operator))
        .send({ role: 'admin' })
        .expect(403);
    });

    it('the last owner cannot be demoted or removed', async () => {
      await http()
        .patch(`/api/v1/users/${owner.user.id}`)
        .set(bearer(owner))
        .send({ role: 'admin' })
        .expect(403);
      await http().delete(`/api/v1/users/${owner.user.id}`).set(bearer(owner)).expect(403);
    });

    it('a role change applies to the next request, not when the token expires', async () => {
      await http()
        .patch(`/api/v1/users/${adminId}`)
        .set(bearer(owner))
        .send({ role: 'operator' })
        .expect(200);
      await addUser(admin, 'operator', 403);
      await http()
        .patch(`/api/v1/users/${adminId}`)
        .set(bearer(owner))
        .send({ role: 'admin' })
        .expect(200);
    });

    it('a removed user is locked out at once', async () => {
      await http().delete(`/api/v1/users/${operatorId}`).set(bearer(owner)).expect(204);
      await http().get('/api/v1/auth/me').set(bearer(operator)).expect(401);
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: operator.refreshToken })
        .expect(401);
    });
  });
});
