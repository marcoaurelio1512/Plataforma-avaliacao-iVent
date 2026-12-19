import { Ban, Copy, Download, FileText, Maximize2, Plus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorState, Loading } from "../../components/States.tsx";
import { api, download, errorMessage } from "../../lib/api.ts";
import { dateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import type { EventPass, SurveySummary } from "../types.ts";
import { EventProjection } from "./EventProjection.tsx";

/** Contagem ao vivo enquanto o painel está aberto (o evento está acontecendo). */
const LIVE_REFRESH_MS = 15_000;

const STATUS: Record<EventPass["status"], { label: string; cls: string }> = {
  active: { label: "Recebendo respostas", cls: "badge-ok" },
  not_started: { label: "Ainda não começou", cls: "badge-warning" },
  ended: { label: "Encerrado", cls: "" },
  full: { label: "Limite atingido", cls: "badge-warning" },
  revoked: { label: "Revogado", cls: "" },
};

/** datetime-local (horário do aparelho) → ISO; vazio → null. */
const toIso = (v: string) => (v ? new Date(v).toISOString() : null);

/** Modo congresso: um único QR aceita quantas pessoas forem necessárias. */
export function EventPassesPanel({ survey, onChanged, notify }: { survey: SurveySummary; onChanged: () => void; notify: (m: string) => void }) {
  const passes = useAsync((signal) => api<EventPass[]>(`/api/admin/surveys/${survey.id}/event-passes`, { signal }), [survey.id]);
  const [label, setLabel] = useState("");
  const [limit, setLimit] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projecting, setProjecting] = useState<EventPass | null>(null);
  const { reload } = passes;

  useEffect(() => {
    const timer = window.setInterval(reload, LIVE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      notify(message);
      reload();
      onChanged();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    const body = { label, maxResponses: limit ? Number(limit) : null, startsAt: toIso(startsAt), endsAt: toIso(endsAt) };
    const created = await run(() => api(`/api/admin/surveys/${survey.id}/event-passes`, { method: "POST", body }), "QR do evento criado");
    if (created) {
      setLabel("");
      setLimit("");
      setStartsAt("");
      setEndsAt("");
    }
  };

  const copy = (url: string) => navigator.clipboard.writeText(url).then(() => notify("Link do evento copiado"), () => notify(url));
  const fail = (e: unknown) => setError(errorMessage(e));
  const base = `/api/admin/surveys/${survey.id}/event-passes`;
  const list = passes.data ?? [];

  return (
    <div className="stack-lg">
      <section className="event-intro">
        <p><b>Um único QR Code para o evento inteiro.</b> Projete no telão ou imprima o cartaz: cada pessoa que escanear responde uma vez, de forma anônima.</p>
        <p className="panel-note">Funciona mesmo se a pesquisa exigir convite individual. As respostas ficam marcadas com o nome do evento e podem ser filtradas nos resultados.</p>
      </section>

      {survey.status !== "published" && <div className="alert alert-warning">A pesquisa precisa estar publicada para o QR do evento aceitar respostas.</div>}

      <form className="event-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <div className="field event-form-name">
          <label htmlFor="ev-label">Nome do evento</label>
          <input id="ev-label" className="input" required minLength={3} maxLength={120} value={label} placeholder="Ex.: Congresso Brasileiro de Pediatria 2027" onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ev-limit">Limite de respostas <span className="dim">(opcional)</span></label>
          <input id="ev-limit" type="number" min={1} className="input" value={limit} placeholder="Sem limite" onChange={(e) => setLimit(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ev-start">Abre em <span className="dim">(opcional)</span></label>
          <input id="ev-start" type="datetime-local" className="input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ev-end">Fecha em <span className="dim">(opcional)</span></label>
          <input id="ev-end" type="datetime-local" className="input" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || label.trim().length < 3}><Plus /> Criar QR do evento</button>
      </form>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {passes.loading && !passes.data && <Loading />}
      {passes.error != null && <ErrorState error={passes.error} onRetry={reload} />}

      <ul className="event-list">
        {list.map((p) => {
          const st = STATUS[p.status];
          const usable = p.status === "active" || p.status === "not_started";
          return (
            <li key={p.id} className={`event-card is-${p.status}`}>
              <img className="event-card-qr" src={`${base}/${p.id}/qr.png`} width={132} height={132} alt={`QR Code do evento ${p.label}`} loading="lazy" />
              <div className="stack-sm grow">
                <div className="row">
                  <span className={`badge ${st.cls}`}>{st.label}</span>
                </div>
                <h3 className="event-card-title">{p.label}</h3>
                <p className="event-card-count">
                  <Users size={16} aria-hidden="true" />
                  <strong className="num">{p.responseCount}</strong>
                  {p.maxResponses ? <span className="dim">de <span className="num">{p.maxResponses}</span> respostas</span> : <span className="dim">resposta(s) · sem limite</span>}
                </p>
                {p.maxResponses && (
                  <div className="event-meter" role="progressbar" aria-valuemin={0} aria-valuemax={p.maxResponses} aria-valuenow={p.responseCount} aria-label="Respostas recebidas">
                    <div style={{ transform: `scaleX(${Math.min(1, p.responseCount / p.maxResponses)})` }} />
                  </div>
                )}
                {(p.startsAt || p.endsAt) && (
                  <p className="dim event-card-window">
                    {p.startsAt && `Abre ${dateTime(p.startsAt)}`}{p.startsAt && p.endsAt && " · "}{p.endsAt && `Fecha ${dateTime(p.endsAt)}`}
                  </p>
                )}
                <div className="url-box">{p.url}</div>
                {p.status !== "revoked" && (
                  <div className="row event-card-actions">
                    <button type="button" className="btn btn-sm btn-primary" disabled={!usable} onClick={() => setProjecting(p)}><Maximize2 /> Projetar</button>
                    <button type="button" className="btn btn-sm" onClick={() => download(`${base}/${p.id}/poster.pdf`).catch(fail)}><FileText /> Cartaz A4</button>
                    <button type="button" className="btn btn-sm" onClick={() => download(`${base}/${p.id}/qr.png`, { download: "1" }).catch(fail)}><Download /> QR (PNG)</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void copy(p.url)}><Copy /> Copiar link</button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-danger"
                      disabled={busy}
                      onClick={() => window.confirm(`Revogar o QR de "${p.label}"? Ele deixa de aceitar respostas na hora. As respostas já recebidas são mantidas.`) && void run(() => api(`${base}/${p.id}/revoke`, { method: "POST" }), "QR do evento revogado")}
                    ><Ban /> Revogar</button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!passes.loading && list.length === 0 && <p className="panel-note">Nenhum QR de evento ainda. Crie o primeiro acima.</p>}

      {projecting && (
        <EventProjection
          pass={list.find((p) => p.id === projecting.id) ?? projecting}
          qrSrc={`${base}/${projecting.id}/qr.png`}
          surveyTitle={survey.title}
          onClose={() => setProjecting(null)}
        />
      )}
    </div>
  );
}
