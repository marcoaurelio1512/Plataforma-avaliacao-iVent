/**
 * Modo congresso: um único link/QR aceita muitas respostas (uma por pessoa),
 * com nome do evento, limite opcional, janela de horário e revogação.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "../db.ts";
import { submissionLimiter, surveySubmissionLimiter } from "../routes/public.ts";
import { signStart } from "../security.ts";
import { AdminClient, idempotencyKey, makeApp, resetDatabase, testConfig, type TestApp } from "./helpers.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

let app: TestApp;
let admin: AdminClient;
let surveyId: string;
let slug: string;

async function publicView(code: string | null): Promise<Json> {
  const qs = code ? `?e=${code}` : "";
  return ((await (await app.request(`/api/public/surveys/${slug}${qs}`)).json()) as Json).data;
}

async function submit(eventCode: string | undefined, payload: Json): Promise<Response> {
  const answers = payload.questions.map((q: Json) =>
    q.section === "quantitative" ? { questionId: q.id, numericValue: 4, special: null } : { questionId: q.id, textValue: null },
  );
  const startedAt = Date.now() - 120_000;
  return app.request(`/api/public/surveys/${slug}/responses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey: idempotencyKey(),
      versionId: payload.versionId,
      startedAt,
      startToken: signStart(slug, startedAt, testConfig.ipHashSalt),
      deviceClass: "mobile",
      website: "",
      eventCode,
      profile: { profession: "physiotherapist" },
      answers,
    }),
  });
}

async function createPass(body: Json): Promise<Json> {
  return admin.json(`/api/admin/surveys/${surveyId}/event-passes`, { method: "POST", body });
}

beforeAll(async () => {
  await resetDatabase();
  app = makeApp();
  admin = new AdminClient(app);
  await admin.login();
  const [first] = await admin.json("/api/admin/surveys");
  const copy = await admin.json(`/api/admin/surveys/${first.id}/duplicate`, { method: "POST" });
  surveyId = copy.id;
  slug = copy.slug;
  // Pesquisa fechada a convites individuais: o acesso de congresso deve abri-la mesmo assim.
  await admin.json(`/api/admin/surveys/${surveyId}/meta`, { method: "PUT", body: { requireInvite: true } });
  await admin.json(`/api/admin/surveys/${surveyId}/status`, { method: "POST", body: { action: "publish" } });
});

afterAll(async () => {
  await closePool();
});

describe("modo congresso: um QR para muitas pessoas", () => {
  let limited: Json;
  let open: Json;

  it("cria um acesso de evento com link próprio", async () => {
    limited = await createPass({ label: "Congresso Brasileiro de Pediatria 2027", maxResponses: 3 });
    expect(limited.code).toMatch(/^[a-z0-9]{10,24}$/);
    expect(limited.url).toBe(`https://avaliacao.exemplo.com/r/${slug}?e=${limited.code}`);
    expect(limited).toMatchObject({ label: "Congresso Brasileiro de Pediatria 2027", maxResponses: 3, responseCount: 0, status: "active" });
  });

  it("recusa nome vazio, limite inválido e janela invertida", async () => {
    const path = `/api/admin/surveys/${surveyId}/event-passes`;
    expect((await admin.request(path, { method: "POST", body: { label: " " } })).status).toBe(400);
    expect((await admin.request(path, { method: "POST", body: { label: "X evento", maxResponses: 0 } })).status).toBe(400);
    const inverted = await admin.request(path, {
      method: "POST",
      body: { label: "Janela invertida", startsAt: "2027-05-02T10:00:00.000Z", endsAt: "2027-05-01T10:00:00.000Z" },
    });
    expect(inverted.status).toBe(400);
  });

  it("abre a pesquisa que exige convite e mostra o nome do evento", async () => {
    const view = await publicView(limited.code);
    expect(view.acceptingResponses).toBe(true);
    expect(view.questions.length).toBeGreaterThan(0);
    expect(view.eventLabel).toBe("Congresso Brasileiro de Pediatria 2027");
    const bad = await publicView("naoexiste12");
    expect(bad.acceptingResponses).toBe(false);
    expect(bad.inviteStatus).toBe("invalid");
  });

  it("o mesmo código aceita várias pessoas até o limite", async () => {
    const payload = await publicView(limited.code);
    for (let i = 0; i < 3; i++) expect((await submit(limited.code, payload)).status).toBe(201);
    const over = await submit(limited.code, payload);
    expect(over.status).toBe(409);
    expect(((await over.json()) as Json).error.message).toMatch(/limite/i);
    expect((await publicView(limited.code)).inviteStatus).toBe("full");

    const [row] = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM survey_responses r JOIN survey_event_passes p ON p.id = r.event_pass_id WHERE p.code = $1`,
      [limited.code],
    );
    expect(row!.n).toBe(3);
  });

  it("uma rede de congresso (mesmo IP) não esbarra no limite por IP", async () => {
    submissionLimiter.reset();
    surveySubmissionLimiter.reset();
    open = await createPass({ label: "Jornada sem limite" });
    const payload = await publicView(open.code);
    const results: number[] = [];
    for (let i = 0; i < 35; i++) results.push((await submit(open.code, payload)).status);
    expect(results.every((s) => s === 201)).toBe(true);
  });

  it("sem código, a pesquisa com convite obrigatório continua fechada", async () => {
    const payload = await publicView(open.code);
    expect((await submit(undefined, payload)).status).toBe(400);
  });

  it("respeita a janela de horário e a revogação", async () => {
    const payload = await publicView(open.code);
    const future = await createPass({ label: "Ainda não começou", startsAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect((await publicView(future.code)).inviteStatus).toBe("not_started");
    expect((await submit(future.code, payload)).status).toBe(409);
    const past = await createPass({ label: "Já terminou", endsAt: new Date(Date.now() - 60_000).toISOString() });
    expect((await publicView(past.code)).inviteStatus).toBe("ended");
    expect((await submit(past.code, payload)).status).toBe(409);

    const toRevoke = await createPass({ label: "Vai ser revogado" });
    await admin.json(`/api/admin/surveys/${surveyId}/event-passes/${toRevoke.id}/revoke`, { method: "POST" });
    expect((await publicView(toRevoke.code)).inviteStatus).toBe("revoked");
    expect((await submit(toRevoke.code, payload)).status).toBe(409);
  });

  it("lista os acessos com contagem e situação, e o resumo da pesquisa soma as respostas do evento", async () => {
    const list: Json[] = await admin.json(`/api/admin/surveys/${surveyId}/event-passes`);
    const byLabel = Object.fromEntries(list.map((p) => [p.label, p]));
    expect(byLabel["Congresso Brasileiro de Pediatria 2027"]).toMatchObject({ responseCount: 3, status: "full" });
    expect(byLabel["Jornada sem limite"]).toMatchObject({ responseCount: 35, status: "active", maxResponses: null });
    expect(byLabel["Vai ser revogado"].status).toBe("revoked");
    expect(byLabel["Ainda não começou"].status).toBe("not_started");
    expect(byLabel["Já terminou"].status).toBe("ended");

    const surveys: Json[] = await admin.json("/api/admin/surveys");
    const s = surveys.find((x) => x.id === surveyId);
    expect(s.eventPassesActive).toBe(1);
    expect(s.eventResponses).toBe(38);
  });

  it("filtra os resultados por evento", async () => {
    const all = await admin.json(`/api/admin/dashboard?surveyId=${surveyId}`);
    const only = await admin.json(`/api/admin/dashboard?surveyId=${surveyId}&eventPassId=${limited.id}`);
    expect(all.overview.completedResponses).toBe(38);
    expect(only.overview.completedResponses).toBe(3);
  });

  it("gera QR em PNG e cartaz em PDF", async () => {
    const png = await admin.request(`/api/admin/surveys/${surveyId}/event-passes/${limited.id}/qr.png`);
    expect(png.headers.get("content-type")).toBe("image/png");
    const pdf = await admin.request(`/api/admin/surveys/${surveyId}/event-passes/${limited.id}/poster.pdf`);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });
});
