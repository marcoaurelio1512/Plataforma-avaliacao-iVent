import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { EventPass } from "../types.ts";

type Props = {
  pass: EventPass;
  qrSrc: string;
  surveyTitle: string;
  onClose: () => void;
};

/** Link curto para quem não consegue escanear: sem protocolo, legível no telão. */
const shortUrl = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * Tela cheia para projetar no telão do congresso: QR enorme, nome do evento e
 * contador de respostas (atualizado pelo painel). Esc ou o botão fecham.
 */
export function EventProjection({ pass, qrSrc, surveyTitle, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // O painel recarrega a contagem periodicamente: a tela cheia não pode depender da identidade de onClose.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const el = ref.current;
    el?.focus();
    // Tela cheia de verdade quando o navegador permite; senão, a sobreposição já ocupa a janela.
    el?.requestFullscreen?.().catch(() => undefined);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  return createPortal(
    <div className="event-projection" role="dialog" aria-modal="true" aria-label={`QR Code do evento ${pass.label}`} tabIndex={-1} ref={ref}>
      <button type="button" className="event-projection-close" aria-label="Fechar projeção" onClick={onClose}><X /></button>
      <p className="event-projection-eyebrow">iVent NeoPed — Avaliação</p>
      <h1 className="event-projection-title">{pass.label}</h1>
      <p className="event-projection-survey">{surveyTitle}</p>
      <img className="event-projection-qr" src={qrSrc} width={1600} height={1600} alt="" />
      <p className="event-projection-call">Aponte a câmera do celular</p>
      <p className="event-projection-url">{shortUrl(pass.url)}</p>
      <p className="event-projection-count" aria-live="polite">
        <strong>{pass.responseCount}</strong> {pass.responseCount === 1 ? "resposta recebida" : "respostas recebidas"}
      </p>
    </div>,
    document.body,
  );
}
