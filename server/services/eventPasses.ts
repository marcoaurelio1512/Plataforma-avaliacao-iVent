/**
 * Modo congresso: acesso de evento multiuso. Um único link/QR (/r/<slug>?e=<código>)
 * aceita muitas respostas, cada uma anônima. Controles: limite opcional,
 * janela de horário e revogação. A resposta guarda de qual evento veio.
 */
import type { PoolClient } from "pg";
import { query, queryOne } from "../db.ts";
import { conflict, notFound } from "../http.ts";
import { inviteCode } from "./invites.ts";

export const EVENT_CODE_RE = /^[a-z0-9]{8,24}$/;
const EVENT_CODE_LENGTH = 10;

export type EventPassStatus = "active" | "not_started" | "ended" | "full" | "revoked";
export type EventAccessStatus = EventPassStatus | "invalid";

export interface EventPassRow {
  id: string;
  code: string;
  label: string;
  maxResponses: number | null;
  responseCount: number;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  status: EventPassStatus;
}

export interface EventPassInput {
  label: string;
  maxResponses: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

type DbRow = {
  id: string;
  code: string;
  label: string;
  max_responses: number | null;
  response_count: number;
  starts_at: Date | null;
  ends_at: Date | null;
  created_at: Date;
  revoked_at: Date | null;
};

const COLUMNS = "id, code, label, max_responses, response_count, starts_at, ends_at, created_at, revoked_at";

export function passStatus(r: Pick<DbRow, "max_responses" | "response_count" | "starts_at" | "ends_at" | "revoked_at">, now = new Date()): EventPassStatus {
  if (r.revoked_at) return "revoked";
  if (r.starts_at && now < r.starts_at) return "not_started";
  if (r.ends_at && now >= r.ends_at) return "ended";
  if (r.max_responses !== null && r.response_count >= r.max_responses) return "full";
  return "active";
}

function toRow(r: DbRow): EventPassRow {
  return {
    id: r.id,
    code: r.code,
    label: r.label,
    maxResponses: r.max_responses,
    responseCount: r.response_count,
    startsAt: r.starts_at?.toISOString() ?? null,
    endsAt: r.ends_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    revokedAt: r.revoked_at?.toISOString() ?? null,
    status: passStatus(r),
  };
}

/** Situação do código para a página pública; o nome do evento só vai quando ativo. */
export async function eventAccess(surveyId: string, code: string): Promise<{ status: EventAccessStatus; label: string | null }> {
  if (!EVENT_CODE_RE.test(code)) return { status: "invalid", label: null };
  const row = await queryOne<DbRow>(`SELECT ${COLUMNS} FROM survey_event_passes WHERE survey_id = $1 AND code = $2`, [surveyId, code]);
  if (!row) return { status: "invalid", label: null };
  const status = passStatus(row);
  return { status, label: status === "active" ? row.label : null };
}

const REFUSALS: Record<Exclude<EventAccessStatus, "active">, string> = {
  invalid: "Este acesso de evento não é válido.",
  revoked: "Este acesso de evento foi cancelado pela equipe da pesquisa.",
  not_started: "O acesso deste evento ainda não está aberto.",
  ended: "O acesso deste evento já foi encerrado.",
  full: "Este evento atingiu o limite de respostas.",
};

/**
 * Dentro da transação da resposta: conta a resposta no evento de forma atômica
 * (o UPDATE trava a linha, então o limite nunca é ultrapassado em envios simultâneos).
 */
export async function consumeEventPass(client: PoolClient, surveyId: string, code: string): Promise<string> {
  const updated = await client.query<{ id: string }>(
    `UPDATE survey_event_passes SET response_count = response_count + 1
      WHERE survey_id = $1 AND code = $2 AND revoked_at IS NULL
        AND (starts_at IS NULL OR starts_at <= now())
        AND (ends_at IS NULL OR ends_at > now())
        AND (max_responses IS NULL OR response_count < max_responses)
      RETURNING id`,
    [surveyId, code],
  );
  if (updated.rows[0]) return updated.rows[0].id;
  const row = await client.query<DbRow>(`SELECT ${COLUMNS} FROM survey_event_passes WHERE survey_id = $1 AND code = $2`, [surveyId, code]);
  const status = row.rows[0] ? passStatus(row.rows[0]) : "invalid";
  throw conflict(REFUSALS[status === "active" ? "invalid" : status]);
}

export async function listEventPasses(surveyId: string): Promise<EventPassRow[]> {
  const rows = await query<DbRow>(`SELECT ${COLUMNS} FROM survey_event_passes WHERE survey_id = $1 ORDER BY created_at DESC`, [surveyId]);
  return rows.map(toRow);
}

export async function getEventPass(surveyId: string, passId: string): Promise<EventPassRow> {
  const row = await queryOne<DbRow>(`SELECT ${COLUMNS} FROM survey_event_passes WHERE id = $1 AND survey_id = $2`, [passId, surveyId]);
  if (!row) throw notFound("Acesso de evento não encontrado.");
  return toRow(row);
}

export async function createEventPass(surveyId: string, input: EventPassInput): Promise<EventPassRow> {
  const exists = await queryOne(`SELECT 1 FROM surveys WHERE id = $1`, [surveyId]);
  if (!exists) throw notFound("Pesquisa não encontrada.");
  const row = await queryOne<DbRow>(
    `INSERT INTO survey_event_passes (survey_id, code, label, max_responses, starts_at, ends_at)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
    [surveyId, inviteCode(EVENT_CODE_LENGTH), input.label, input.maxResponses, input.startsAt, input.endsAt],
  );
  return toRow(row!);
}

export async function revokeEventPass(surveyId: string, passId: string): Promise<void> {
  const rows = await query(
    `UPDATE survey_event_passes SET revoked_at = now() WHERE id = $1 AND survey_id = $2 AND revoked_at IS NULL RETURNING id`,
    [passId, surveyId],
  );
  if (!rows.length) throw conflict("Acesso inexistente ou já revogado.");
}
