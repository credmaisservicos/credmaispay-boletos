"""Regras puras de decisão do 1:1 facial. Sem modelos aqui: recebe números e devolve estados separados.

Os limiares são padrões documentados (SFace: cosseno 0,363 da própria OpenCV), NÃO calibrados com a população real:
a homologação física (fotos impressas, telas, câmeras) continua pendente e o resultado nunca decide crédito.
"""
from statistics import median

# Increment when any decision threshold or aggregation rule changes.
THRESHOLDS_VERSION = "sface-minifasnet-v1"
MATCH_OK = 0.363          # cosseno SFace >= isto: compatível
MATCH_DIFFERENT = 0.25    # abaixo disto: divergente; entre os dois: inconclusivo
SPOOF_REAL_MIN = 0.70     # probabilidade média de "real" para não haver sinal de apresentação
SPOOF_SUSPECT_MAX = 0.30  # abaixo disto: sinal de foto/tela
MIN_FACE_SIDE = 90        # px do lado menor da caixa do rosto (selfie)
MIN_DOC_FACE_SIDE = 60    # a foto do documento é pequena no documento inteiro
MIN_DETECTION = 0.80
MIN_SHARPNESS = 40.0      # variância do Laplaciano do recorte do rosto
BRIGHTNESS = (50.0, 215.0)
MIN_FRAMES = 2


def quality_of(face: dict | None, min_side: int = MIN_FACE_SIDE) -> dict:
    """Estado de qualidade de uma captura (documento ou quadro)."""
    if face is None:
        return {"state": "inconclusive", "reasons": ["sem_rosto"]}
    reasons = []
    if face["count"] > 1:
        reasons.append("mais_de_um_rosto")
    if face["detection"] < MIN_DETECTION:
        reasons.append("deteccao_fraca")
    if min(face["width"], face["height"]) < min_side:
        reasons.append("rosto_pequeno")
    if face["sharpness"] < MIN_SHARPNESS:
        reasons.append("desfocado")
    if not BRIGHTNESS[0] <= face["brightness"] <= BRIGHTNESS[1]:
        reasons.append("iluminacao")
    return {"state": "ok" if not reasons else "inconclusive", "reasons": reasons}


def match_state(cosine: float | None) -> str:
    if cosine is None:
        return "inconclusive"
    if cosine >= MATCH_OK:
        return "compatible"
    return "different" if cosine < MATCH_DIFFERENT else "inconclusive"


def spoof_state(scores: list[float]) -> str:
    """Sinal auxiliar contra foto/tela estática. Nunca é prova de vida."""
    if len(scores) < MIN_FRAMES:
        return "inconclusive"
    value = median(scores)
    if value >= SPOOF_REAL_MIN:
        return "no_signal"
    return "suspect" if value <= SPOOF_SUSPECT_MAX else "inconclusive"


def decide(document: dict | None, frames: list[dict]) -> dict:
    """document: {face, embedding}; frames: [{face, embedding, spoof}]. Devolve estados separados e o geral."""
    doc_quality = quality_of(document["face"] if document else None, MIN_DOC_FACE_SIDE)
    frame_quality = [quality_of(frame["face"]) for frame in frames]
    good = [f for f, q in zip(frames, frame_quality) if q["state"] == "ok"]
    quality_state = "ok" if doc_quality["state"] == "ok" and len(good) >= MIN_FRAMES else "inconclusive"
    cosines = [float(f["cosine"]) for f in good if f.get("cosine") is not None]
    # Mediana dos quadros bons: um quadro ruim isolado não decide.
    cosine = median(cosines) if cosines and quality_state == "ok" else None
    match = match_state(cosine)
    spoof = spoof_state([float(f["spoof"]) for f in good if f.get("spoof") is not None])
    if match == "compatible" and quality_state == "ok" and spoof == "no_signal":
        overall = "verified"
    elif match == "different" and quality_state == "ok":
        overall = "failed"
    else:
        overall = "inconclusive"
    return {
        "overall": overall,
        "thresholds_version": THRESHOLDS_VERSION,
        "match": {"state": match, "cosine": None if cosine is None else round(cosine, 4)},
        "quality": {"state": quality_state, "document": doc_quality, "frames": frame_quality, "usable_frames": len(good)},
        "antispoof": {"state": spoof, "scores": [round(float(f["spoof"]), 4) for f in good if f.get("spoof") is not None], "note": "sinal auxiliar; não é prova de vida"},
    }
