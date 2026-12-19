-- Modo congresso: um único código (link/QR) aceita muitas respostas anônimas.
-- Serve para eventos em que convites individuais são inviáveis.
CREATE TABLE survey_event_passes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id      UUID NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  code           TEXT NOT NULL UNIQUE,
  -- Nome do evento (ex.: "Congresso Brasileiro de Pediatria 2027").
  label          TEXT NOT NULL,
  -- Teto opcional de respostas por este código (NULL = sem limite).
  max_responses  INTEGER CHECK (max_responses IS NULL OR max_responses > 0),
  response_count INTEGER NOT NULL DEFAULT 0,
  starts_at      TIMESTAMPTZ,
  ends_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at     TIMESTAMPTZ,
  CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at)
);
CREATE INDEX survey_event_passes_survey_idx ON survey_event_passes (survey_id, created_at);

-- Origem da resposta: permite filtrar resultados por evento.
ALTER TABLE survey_responses ADD COLUMN event_pass_id UUID REFERENCES survey_event_passes(id) ON DELETE SET NULL;
CREATE INDEX survey_responses_event_pass_idx ON survey_responses (event_pass_id) WHERE event_pass_id IS NOT NULL;
