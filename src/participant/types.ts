import type { AnswerInput, ProfileInput, QuestionDef } from "../../shared/domain.ts";
import type { PublicProfileForm } from "../../shared/profileForm.ts";

export interface PublicSurvey {
  slug: string;
  status: string;
  acceptingResponses: boolean;
  inviteRequired?: boolean;
  inviteStatus?: "missing" | "invalid" | "used" | "revoked" | "not_started" | "ended" | "full";
  /** Modo congresso: nome do evento do QR usado para abrir a pesquisa. */
  eventLabel?: string | null;
  title: string;
  instructions?: string;
  openSectionTitle?: string;
  versionId?: string;
  startToken?: string;
  iventVersionLabel?: string | null;
  research?: {
    consentText: string | null;
    participantInfo: string | null;
    institution: string | null;
    leadResearcher: string | null;
    protocolNumber: string | null;
  };
  questions?: QuestionDef[];
  /** Textos, campos opcionais e opções da tela de perfil (editáveis em Configurações). */
  profileForm?: PublicProfileForm;
}

export type AnswerMap = Record<string, AnswerInput>;

export interface Draft {
  idempotencyKey: string;
  startedAt: number;
  /** Token assinado pelo servidor na primeira abertura (mantido no rascunho). */
  startToken?: string;
  step: number;
  consent: boolean;
  profile: ProfileInput;
  answers: AnswerMap;
}
