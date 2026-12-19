/** Modo congresso: acessos de evento multiuso, QR para projetar e cartaz A4 para imprimir. */
import { Hono, type Context } from "hono";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { z } from "zod";
import { audit } from "../auth.ts";
import type { AppEnv } from "../context.ts";
import { ok, readJson } from "../http.ts";
import { pdfText } from "../services/exports/pdf.ts";
import { createEventPass, getEventPass, listEventPasses, revokeEventPass } from "../services/eventPasses.ts";
import { getSurveyDetail } from "../services/surveys.ts";
import { eventPassCreateSchema } from "../validation.ts";
import { publicUrlFor } from "./adminSurveys.ts";

const idParam = z.uuid();
const A4 = { w: 595.28, h: 841.89 };
const QR_PNG_WIDTH = 1600;
const POSTER_QR_SIZE = 340;

export function createAdminEventPassRoutes() {
  const app = new Hono<AppEnv>();

  const passUrl = (c: Context<AppEnv>, slug: string, code: string) =>
    `${publicUrlFor(c, slug, c.get("config").publicBaseUrl)}?e=${code}`;

  app.get("/api/admin/surveys/:id/event-passes", async (c) => {
    const survey = await getSurveyDetail(idParam.parse(c.req.param("id")));
    const passes = await listEventPasses(survey.id);
    return ok(c, passes.map((p) => ({ ...p, url: passUrl(c, survey.slug, p.code) })));
  });

  app.post("/api/admin/surveys/:id/event-passes", async (c) => {
    const survey = await getSurveyDetail(idParam.parse(c.req.param("id")));
    const body = await readJson(c, eventPassCreateSchema);
    const pass = await createEventPass(survey.id, body);
    await audit(c.get("admin").id, "event_pass_created", { entity: "survey", entityId: survey.id, details: { passId: pass.id, maxResponses: pass.maxResponses }, ipHash: c.get("ipHash") });
    return ok(c, { ...pass, url: passUrl(c, survey.slug, pass.code) }, 201);
  });

  app.post("/api/admin/surveys/:id/event-passes/:passId/revoke", async (c) => {
    const id = idParam.parse(c.req.param("id"));
    const passId = idParam.parse(c.req.param("passId"));
    await revokeEventPass(id, passId);
    await audit(c.get("admin").id, "event_pass_revoked", { entity: "survey_event_pass", entityId: passId, ipHash: c.get("ipHash") });
    return ok(c, { revoked: true });
  });

  /** QR em alta resolução: nítido quando projetado num telão ou colado num slide. */
  app.get("/api/admin/surveys/:id/event-passes/:passId/qr.png", async (c) => {
    const survey = await getSurveyDetail(idParam.parse(c.req.param("id")));
    const pass = await getEventPass(survey.id, idParam.parse(c.req.param("passId")));
    const png = await QRCode.toBuffer(passUrl(c, survey.slug, pass.code), {
      type: "png",
      width: QR_PNG_WIDTH,
      margin: 2,
      // Nível "Q": continua legível de longe e com reflexo de projetor.
      errorCorrectionLevel: "Q",
      color: { dark: "#1a2230", light: "#ffffff" },
    });
    c.header("Content-Type", "image/png");
    c.header("Cache-Control", "no-store");
    if (c.req.query("download")) c.header("Content-Disposition", `attachment; filename="qr-evento-${pass.code}.png"`);
    return c.body(new Uint8Array(png));
  });

  /** Cartaz A4: nome do evento, QR grande e instruções curtas, para mesas e banners. */
  app.get("/api/admin/surveys/:id/event-passes/:passId/poster.pdf", async (c) => {
    const survey = await getSurveyDetail(idParam.parse(c.req.param("id")));
    const pass = await getEventPass(survey.id, idParam.parse(c.req.param("passId")));
    const url = passUrl(c, survey.slug, pass.code);
    const png = await QRCode.toBuffer(url, { width: 1200, margin: 1, errorCorrectionLevel: "Q" });

    const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `${pdfText(pass.label)} — ${pdfText(survey.title)}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (b: Buffer) => chunks.push(b));
    const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
    const width = A4.w - 96;

    doc.rect(0, 0, A4.w, 10).fill("#2f7de1");
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#2f7de1").text("IVENT NEOPED — AVALIAÇÃO", 48, 56, { width, align: "center", characterSpacing: 2 });
    doc.font("Helvetica-Bold").fontSize(26).fillColor("#1a2230").text(pdfText(pass.label), 48, 86, { width, align: "center" });
    doc.font("Helvetica").fontSize(13).fillColor("#4a586e").text(pdfText(survey.title), { width, align: "center" });

    const qrY = Math.max(doc.y + 28, 220);
    doc.image(png, (A4.w - POSTER_QR_SIZE) / 2, qrY, { width: POSTER_QR_SIZE, height: POSTER_QR_SIZE });

    const textY = qrY + POSTER_QR_SIZE + 24;
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#1a2230").text("Aponte a câmera do celular", 48, textY, { width, align: "center" });
    doc.font("Helvetica").fontSize(12).fillColor("#4a586e")
      .text("Leva cerca de 10 minutos · resposta anônima · uma resposta por pessoa", { width, align: "center" });
    doc.moveDown(1.2);
    doc.font("Courier").fontSize(10).fillColor("#4a586e").text(url, { width, align: "center" });
    if (pass.endsAt) {
      const until = new Date(pass.endsAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
      doc.moveDown(0.6).font("Helvetica").fontSize(10).text(`Respostas até ${until}`, { width, align: "center" });
    }
    doc.end();

    const pdf = await done;
    await audit(c.get("admin").id, "event_pass_poster", { entity: "survey_event_pass", entityId: pass.id, ipHash: c.get("ipHash") });
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `attachment; filename="cartaz-evento-${pass.code}.pdf"`);
    return c.body(new Uint8Array(pdf));
  });

  return app;
}
