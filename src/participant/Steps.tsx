import { ArrowRight, CheckCircle2, ClipboardCheck, Pencil, ShieldCheck } from "lucide-react";
import type { ProfileInput, ProfileOption, QuestionDef } from "../../shared/domain.ts";
import { PROFILE_TEXT_MAX, missingRequired, type ProfileAnswerValue } from "../../shared/profileForm.ts";
import { answerSummary, isAnswered } from "./QuestionInputs.tsx";
import type { AnswerMap, PublicSurvey } from "./types.ts";

export function Welcome({ survey, consent, onConsent, onStart, restored, onRestart, preview = false }: {
  survey: PublicSurvey;
  consent: boolean;
  onConsent: (v: boolean) => void;
  onStart: () => void;
  restored: boolean;
  onRestart: () => void;
  preview?: boolean;
}) {
  const research = survey.research;
  const needsConsent = Boolean(research?.consentText);
  const quantCount = survey.questions!.filter((q) => q.section === "quantitative").length;
  const openCount = survey.questions!.length - quantCount;
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <p className="eyebrow">{survey.eventLabel ? survey.eventLabel : "Bem-vindo"}</p>
      <h1 id="welcome-title" className="welcome-title">{survey.title}</h1>
      <div className="welcome-meta">
        <span className="badge badge-accent">{quantCount} afirmações</span>
        <span className="badge">{openCount} perguntas abertas</span>
        <span className="badge">≈ 10 minutos</span>
        {survey.iventVersionLabel && <span className="badge badge-ok">{survey.iventVersionLabel}</span>}
      </div>
      {survey.instructions && <div className="instructions">{survey.instructions}</div>}
      <div className="privacy-note">
        <ShieldCheck aria-hidden="true" />
        <p>Participação anônima: não pedimos nome, e-mail nem contato. Pedimos apenas sua categoria profissional e, se quiser, sua experiência prévia.</p>
      </div>
      {research?.participantInfo && (
        <details className="research-box">
          <summary>Informações ao participante</summary>
          <div className="instructions">{research.participantInfo}</div>
          <p className="hint">
            {[research.institution, research.leadResearcher && `Pesquisador responsável: ${research.leadResearcher}`, research.protocolNumber && `Protocolo: ${research.protocolNumber}`].filter(Boolean).join(" · ")}
          </p>
        </details>
      )}
      {needsConsent && (
        <div className="research-box">
          <p className="field-label">Termo de consentimento</p>
          <div className="instructions consent-text">{research!.consentText}</div>
          <label className="checkbox consent-check">
            <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} />
            Li e concordo em participar.
          </label>
        </div>
      )}
      {restored && (
        <div className="alert alert-info">
          <ClipboardCheck />
          <div className="row grow">
            <span className="grow">Encontramos respostas salvas neste aparelho. Você pode continuar de onde parou.</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onRestart}>Recomeçar do zero</button>
          </div>
        </div>
      )}
      <div className="flow-actions">
        <button type="button" className="btn btn-primary btn-lg" disabled={needsConsent && !consent && !preview} onClick={onStart}>
          {restored ? "Continuar" : "Começar"} <ArrowRight />
        </button>
      </div>
    </section>
  );
}

function OptionCards({ name, options, selected, onToggle, multiple = false }: { name: string; options: ProfileOption[]; selected: string[]; onToggle: (code: string) => void; multiple?: boolean }) {
  return (
    <div className="option-cards" role={multiple ? "group" : "radiogroup"} aria-label={name}>
      {options.map((o) => {
        const active = selected.includes(o.code);
        return (
          <button key={o.code} type="button" role={multiple ? "checkbox" : "radio"} aria-checked={active} className={`option-card${active ? " is-active" : ""}`} onClick={() => onToggle(o.code)}>
            <span className="choice-mark" aria-hidden="true">{active && <CheckCircle2 />}</span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

type PublicField = NonNullable<PublicSurvey["profileForm"]>["fields"][number];

function ProfileQuestion({ field, value, onChange }: { field: PublicField; value: ProfileAnswerValue | undefined; onChange: (v: ProfileAnswerValue | undefined) => void }) {
  if (field.type === "text") {
    return <input className="input" aria-label={field.label} maxLength={PROFILE_TEXT_MAX} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  }
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const toggle = (code: string) => {
    if (field.type === "multiple") {
      const next = selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code];
      onChange(next.length ? next : undefined);
    } else {
      onChange(selected.includes(code) && !field.required ? undefined : code);
    }
  };
  return (
    <>
      {field.type === "multiple" && <p className="hint">Selecione todas as opções que se aplicam.</p>}
      <OptionCards name={field.label} options={field.options} selected={selected} onToggle={toggle} multiple={field.type === "multiple"} />
    </>
  );
}

const RequiredTag = ({ required }: { required: boolean }) => (required ? <span className="req">obrigatório</span> : <span className="opt">opcional</span>);

export function Profile({ survey, profile, onChange, showError }: { survey: PublicSurvey; profile: ProfileInput; onChange: (p: ProfileInput) => void; showError: boolean }) {
  const form = survey.profileForm!;
  const missing = showError ? missingRequired(form, profile) : null;
  const setAnswer = (key: string, value: ProfileAnswerValue | undefined) => {
    const { [key]: _removed, ...rest } = profile.answers;
    onChange({ ...profile, answers: value === undefined ? rest : { ...rest, [key]: value } });
  };
  const errorFor = (label: string) => missing === label && <p className="field-error" role="alert">Responda “{label}” para continuar.</p>;
  return (
    <section className="stack-lg" aria-labelledby="profile-title">
      <div className="stack-sm">
        <p className="eyebrow">Perfil profissional</p>
        <h2 id="profile-title" className="step-title">{form.title}</h2>
        {form.subtitle && <p className="muted">{form.subtitle}</p>}
      </div>
      {form.profession && (
        <fieldset className="profile-group">
          <legend>{form.profession.label} <RequiredTag required={form.profession.required} /></legend>
          <OptionCards
            name={form.profession.label}
            options={form.profession.options}
            selected={profile.profession ? [profile.profession] : []}
            onToggle={(code) => onChange({ ...profile, profession: profile.profession === code && !form.profession!.required ? null : code })}
          />
          {errorFor(form.profession.label)}
        </fieldset>
      )}
      {form.fields.map((field) => (
        <fieldset key={field.key} className="profile-group">
          <legend>{field.label} <RequiredTag required={field.required} /></legend>
          <ProfileQuestion field={field} value={profile.answers[field.key]} onChange={(v) => setAnswer(field.key, v)} />
          {errorFor(field.label)}
        </fieldset>
      ))}
    </section>
  );
}

export function Review({ survey, answers, onEdit, missing }: { survey: PublicSurvey; answers: AnswerMap; onEdit: (index: number) => void; missing: QuestionDef[] }) {
  return (
    <section className="stack-lg" aria-labelledby="review-title">
      <div className="stack-sm">
        <p className="eyebrow">Revisar</p>
        <h2 id="review-title" className="step-title">Confira suas respostas</h2>
        <p className="muted">Toque em qualquer item para alterar. Nada é enviado até você confirmar.</p>
      </div>
      {missing.length > 0 && (
        <div className="alert alert-warning" role="alert">
          <span>Faltam {missing.length} pergunta(s) obrigatória(s). Elas estão destacadas abaixo.</span>
        </div>
      )}
      <ol className="review-list">
        {survey.questions!.map((q, i) => {
          const a = answers[q.id!];
          const answered = isAnswered(q, a);
          const isMissing = missing.includes(q);
          return (
            <li key={q.id} className={`review-item${isMissing ? " is-missing" : ""}`}>
              <button type="button" className="review-btn" onClick={() => onEdit(i)}>
                <span className="review-index num">{i + 1}</span>
                <span className="review-body">
                  <span className="review-q">{q.text}</span>
                  <span className={`review-a${answered ? "" : " dim"}`}>{answerSummary(q, a)}</span>
                  {a?.comment?.trim() && <span className="review-c">Comentário: {a.comment.trim()}</span>}
                </span>
                <Pencil className="review-edit" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Thanks() {
  return (
    <section className="thanks" aria-labelledby="thanks-title">
      <div className="thanks-icon"><CheckCircle2 aria-hidden="true" /></div>
      <h1 id="thanks-title" className="welcome-title">Obrigado por participar!</h1>
      <p className="muted">Suas respostas foram registradas com sucesso. Elas ajudam diretamente a evoluir o iVent NeoPed.</p>
      <p className="hint">Você já pode fechar esta página.</p>
    </section>
  );
}
