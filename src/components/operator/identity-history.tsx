import { ScanFace } from "lucide-react";
import Link from "next/link";
import { formatDateTime } from "@/lib/ui/labels";

const STATUS: Record<string, string> = {
  not_configured: "Não configurada", pending: "Aguardando o cliente", processing: "Comparando", verified: "Rosto compatível com o documento, sem sinal de foto ou tela", failed: "Rosto divergente", inconclusive: "Inconclusiva", expired: "Link expirado ou substituído",
};
const MATCH: Record<string, string> = { compatible: "compatível", different: "divergente", inconclusive: "inconclusiva" };
const QUALITY: Record<string, string> = { ok: "boa", inconclusive: "insuficiente" };
const SPOOF: Record<string, string> = { no_signal: "sem sinal de foto ou tela", suspect: "possível uso de foto ou tela", inconclusive: "inconclusivo" };
const REASONS: Record<string, string> = { sem_rosto: "rosto não encontrado", mais_de_um_rosto: "mais de um rosto", deteccao_fraca: "detecção fraca", rosto_pequeno: "rosto pequeno", desfocado: "imagem desfocada", iluminacao: "iluminação ruim", documento_ausente: "documento ausente", servico_indisponivel: "serviço indisponível", resposta_invalida: "resposta inválida do serviço", recusado: "imagem recusada pelo serviço" };
const SOURCE = { camera: "Câmera informada pelo navegador", upload: "Foto enviada. Captura ao vivo sem confirmação.", unknown: "Origem da foto sem confirmação." };

type IdentityResult = { match?: { state: string; cosine: number | null }; quality?: { state: string; document?: { reasons: string[] }; frames?: { reasons: string[] }[] }; antispoof?: { state: string }; reason?: string; capture_source?: keyof typeof SOURCE; thresholds_version?: string };
type Check = { id: string; status: string; created_at: string; finished_at: string | null; attempts: number; unavailable_attempts: number; result: IdentityResult | null };
type Artifact = { id: string; check_id: string; attempt: number; artifact: string };
const ARTIFACT_LABEL: Record<string, string> = { document: "documento", "frame-0": "rosto 1", "frame-1": "rosto 2", "frame-2": "rosto 3", "frame-3": "rosto 4" };

export function IdentityHistory({ checks, artifacts = [], unavailable, reviewEnabled }: { checks: Check[]; artifacts?: Artifact[]; unavailable?: boolean; reviewEnabled?: boolean }) {
  return <>
    <h3 className="insights-title"><ScanFace size={14} className="mr-1 inline" aria-hidden="true" />Identidade (comparação facial 1:1)</h3>
    {reviewEnabled && <p><Link className="disclosure-button" href="/operador/identidade">Abrir fila de identidade no aceite</Link></p>}
    {unavailable ? <p className="status-explainer">Não foi possível carregar o histórico de verificações.</p>
      : checks.length === 0 ? <p className="status-explainer">Nenhuma captura foi pedida ao cliente. A conferência documental e humana continua normalmente.</p>
      : <ul className="insight-list" aria-label="Histórico de verificações">{checks.map((check, index) => {
        const { match, quality, antispoof, reason, capture_source, thresholds_version } = check.result ?? {};
        const reasons = [...new Set([...(quality?.document?.reasons ?? []), ...(quality?.frames ?? []).flatMap((frame) => frame.reasons), ...(reason ? [reason] : [])])].map((code) => REASONS[code] ?? code);
        const alert = antispoof?.state === "suspect";
        // Old workers set `failed` for a presentation alert even when faces match.
        const status = check.status === "failed" && alert && match?.state !== "different" ? STATUS.inconclusive : STATUS[check.status] ?? check.status;
        return <li key={check.id}><details className="cancel-details" open={index === 0}>
          <summary className="disclosure-button">{formatDateTime(check.created_at)} · {status} · {check.attempts} {check.attempts === 1 ? "tentativa" : "tentativas"}{check.unavailable_attempts > 0 && ` · ${check.unavailable_attempts} ${check.unavailable_attempts === 1 ? "indisponibilidade" : "indisponibilidades"}`}{alert && " · Sinal de foto ou tela"}</summary>
          {check.finished_at && <p className="status-explainer">{SOURCE[capture_source ?? "unknown"] ?? SOURCE.unknown}</p>}
          {(match || quality || antispoof || thresholds_version) && <ul className="insight-list">
            {match && <li>Comparação com o documento: {MATCH[match.state] ?? match.state}{typeof match.cosine === "number" ? ` (similaridade ${match.cosine.toFixed(2)})` : ""}</li>}
            {quality && <li>Qualidade das fotos: {QUALITY[quality.state] ?? quality.state}{reasons.length > 0 && ` · ${reasons.join(", ")}`}</li>}
            {antispoof && <li>Sinal auxiliar: {SPOOF[antispoof.state] ?? antispoof.state}</li>}
            {thresholds_version && <li>Versão dos limiares: {thresholds_version}</li>}
          </ul>}
          {artifacts.filter((artifact) => artifact.check_id === check.id).length > 0 && <p className="status-explainer">Evidências preservadas: {artifacts.filter((artifact) => artifact.check_id === check.id).map((artifact) => <span key={artifact.id} className="mr-2"><a className="table-link" href={`/api/operador/identidade-aplicacao/${artifact.id}`} target="_blank" rel="noreferrer">{ARTIFACT_LABEL[artifact.artifact] ?? artifact.artifact} · tentativa {artifact.attempt}</a></span>)}</p>}
          {!quality && reasons.length > 0 && <p className="status-explainer">Motivo: {reasons.join(", ")}.</p>}
        </details></li>;
      })}</ul>}
    <p className="status-explainer">Comparação 1:1 com YuNet e UniFace/AuraFace e sinal auxiliar MiniFASNet contra foto ou tela. A captura não é prova de vida homologada. A decisão de crédito é humana.</p>
  </>;
}
