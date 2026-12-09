"""Motores: OCR (RapidOCR/PP-OCR em ONNX) e rosto (YuNet, UniFace/AuraFace, MiniFASNet)."""
import os
import pathlib
import time

import cv2
import numpy as np

import decision
import limits

MODELS = pathlib.Path(os.environ.get("VISION_MODELS_DIR", pathlib.Path(__file__).parent / "models"))
FACE_EDGE = 1280  # selfie
DOC_EDGE = 2000   # documento inteiro: o rosto é pequeno nele


def shrink(image: np.ndarray, max_edge: int) -> np.ndarray:
    scale = max_edge / max(image.shape[:2])
    return image if scale >= 1 else cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)


def decode(data: bytes, max_edge: int) -> np.ndarray:
    if limits.sniff(data) not in ("image/jpeg", "image/png"):
        raise limits.Rejected(415, "tipo_nao_aceito")
    limits.check_image(data)
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise limits.Rejected(422, "imagem_invalida")
    return shrink(image, max_edge)


# --------------------------------------------------------------------------- OCR
_ocr = None


def _engine():
    global _ocr
    if _ocr is None:
        from rapidocr_onnxruntime import RapidOCR
        # text_score=0: devolve também as caixas mal lidas, para contá-las (perda silenciosa de linha = valor errado).
        _ocr = RapidOCR(text_score=0.0)
    return _ocr


READ_MIN = 0.5  # confiança mínima por caixa para entrar no texto


def page_text(lines: list) -> tuple[str, float, int]:
    """Junta as linhas do OCR por proximidade vertical (extrato é tabela) e devolve (texto, confiança média, caixas ilegíveis).

    Caixa ilegível = detectada mas lida em branco ou com confiança baixa: o texto dela NÃO entra e a página
    fica marcada, porque uma linha perdida em silêncio mudaria o cálculo de renda/despesa."""
    unreadable = sum(1 for _, text, score in lines if not text.strip() or float(score) < READ_MIN)
    lines = [line for line in lines if line[1].strip() and float(line[2]) >= READ_MIN]
    items = []
    for box, text, score in lines:
        ys = [point[1] for point in box]
        xs = [point[0] for point in box]
        items.append((sum(ys) / len(ys), min(xs), max(ys) - min(ys), text, float(score)))
    if not items:
        return "", 0.0, unreadable
    items.sort()
    height = float(np.median([item[2] for item in items])) or 1.0
    rows, current, anchor = [], [], items[0][0]
    for item in items:
        if abs(item[0] - anchor) > height * 0.6 and current:
            rows.append(current)
            current = []
        if not current:
            anchor = item[0]
        current.append(item)
    rows.append(current)
    text = "\n".join("  ".join(i[3] for i in sorted(row, key=lambda i: i[1])) for row in rows)
    return text, sum(i[4] for i in items) / len(items), unreadable


def _pdf_pages(data: bytes, deadline: float):
    import pypdfium2 as pdfium
    try:
        pdf = pdfium.PdfDocument(data)
    except Exception as error:  # noqa: BLE001
        raise limits.Rejected(422, "pdf_invalido") from error
    try:
        total = len(pdf)
    except Exception as error:  # noqa: BLE001
        pdf.close()
        raise limits.Rejected(422, "pdf_invalido") from error
    if total < 1:
        pdf.close()
        raise limits.Rejected(422, "pdf_vazio")
    try:
        for index in range(min(total, limits.MAX_PAGES)):
            if time.monotonic() > deadline:
                return
            page = pdf[index]
            try:
                width, height = page.get_size()
                scale = min(2.0, limits.MAX_EDGE / max(width, height))
                image = cv2.cvtColor(np.array(page.render(scale=scale).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR)
            finally:
                page.close()
            yield index + 1, image, total
            del image
    finally:
        pdf.close()


def ocr(data: bytes, deadline: float) -> dict:
    kind = limits.sniff(data)
    if kind is None:
        raise limits.Rejected(415, "tipo_nao_aceito")
    total = 1
    if kind == "application/pdf":
        source = _pdf_pages(data, deadline)
    else:
        source = [(1, decode(data, limits.MAX_EDGE), 1)]
    pages = []
    for number, image, page_total in source:
        total = page_total
        if time.monotonic() > deadline:
            break
        result, _ = _engine()(image)
        limits.check_deadline(deadline)
        text, confidence, unreadable = page_text(result or [])
        limits.check_deadline(deadline)
        pages.append({"page": number, "text": text, "chars": len(text), "confidence": round(confidence, 4), "unreadable": unreadable, "source": "ocr"})
        del result, image
    expected = min(total, limits.MAX_PAGES)
    return {"kind": kind, "pages": pages, "total_pages": total, "truncated": total > limits.MAX_PAGES,
            "timed_out": len(pages) < expected, "engine": "rapidocr-onnxruntime-1.4.4/pp-ocrv4"}


# --------------------------------------------------------------------------- Rosto
class Faces:
    def __init__(self, models: pathlib.Path = MODELS):
        import onnxruntime as ort
        from uniface.recognition.base import BaseRecognizer, PreprocessConfig

        class LocalAuraFace(BaseRecognizer):
            def __init__(self):
                super().__init__(
                    model_path=str(models / "auraface_r100.onnx"),
                    preprocessing=PreprocessConfig(input_mean=127.5, input_std=127.5, input_size=(112, 112)),
                    providers=["CPUExecutionProvider"],
                )

        self.detector = cv2.FaceDetectorYN.create(str(models / "yunet.onnx"), "", (320, 320), 0.6, 0.3, 10)
        self.recognizer = LocalAuraFace()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        self.spoof = [(ort.InferenceSession(str(models / name), options, providers=["CPUExecutionProvider"]), scale)
                      for name, scale in (("minifasnet_v2.onnx", 2.7), ("minifasnet_v1se.onnx", 4.0))]

    def analyse(self, image: np.ndarray, *, spoof: bool, deadline: float) -> dict | None:
        height, width = image.shape[:2]
        self.detector.setInputSize((width, height))
        limits.check_deadline(deadline)
        _, found = self.detector.detect(image)
        limits.check_deadline(deadline)
        if found is None or not len(found):
            return None
        row = max(found, key=lambda r: r[2] * r[3])  # maior rosto
        x, y, w, h = (int(max(0, v)) for v in row[:4])
        if w < 2 or h < 2:
            return None
        crop = cv2.cvtColor(image[y:y + h, x:x + w], cv2.COLOR_BGR2GRAY)
        if crop.size == 0:
            return None
        limits.check_deadline(deadline)
        landmarks = np.asarray(row[4:14], dtype=np.float32).reshape(5, 2)
        embedding = self.recognizer.get_normalized_embedding(image, landmarks)
        limits.check_deadline(deadline)
        out = {"count": int(len(found)), "detection": float(row[14]), "width": w, "height": h,
               "sharpness": float(cv2.Laplacian(crop, cv2.CV_64F).var()), "brightness": float(crop.mean()),
               "embedding": embedding}
        if spoof:
            out["spoof"] = self._real_probability(image, (x, y, w, h), deadline)
        return out

    def _real_probability(self, image: np.ndarray, box: tuple[int, int, int, int], deadline: float) -> float:
        src_h, src_w = image.shape[:2]
        x, y, w, h = box
        scores = []
        for session, scale in self.spoof:
            k = min((src_h - 1) / h, (src_w - 1) / w, scale)
            nw, nh = w * k, h * k
            cx, cy = x + w / 2, y + h / 2
            x1, y1 = max(0, int(cx - nw / 2)), max(0, int(cy - nh / 2))
            x2, y2 = min(src_w - 1, int(cx + nw / 2)), min(src_h - 1, int(cy + nh / 2))
            size = session.get_inputs()[0].shape[2:]
            face = cv2.resize(image[y1:y2 + 1, x1:x2 + 1], (int(size[1]), int(size[0]))).astype(np.float32)
            limits.check_deadline(deadline)
            logits = session.run(None, {session.get_inputs()[0].name: face.transpose(2, 0, 1)[None]})[0]
            limits.check_deadline(deadline)
            e = np.exp(logits - logits.max(axis=1, keepdims=True))
            scores.append(float((e / e.sum(axis=1, keepdims=True))[0, 1]))  # índice 1 = "real" neste export
        return sum(scores) / len(scores)

    def cosine(self, a, b) -> float:
        left = np.asarray(a, dtype=np.float32).ravel()
        right = np.asarray(b, dtype=np.float32).ravel()
        denominator = float(np.linalg.norm(left) * np.linalg.norm(right))
        return float(np.dot(left, right) / denominator) if denominator else 0.0


def compare(faces: Faces, document: bytes, frames: list[bytes], deadline: float) -> dict:
    limits.check_deadline(deadline)
    document_image = decode(document, DOC_EDGE)
    limits.check_deadline(deadline)
    doc_face = faces.analyse(document_image, spoof=False, deadline=deadline)
    limits.check_deadline(deadline)
    if doc_face is not None:
        doc_face["count"] = 1  # documento costuma ter foto secundária/holograma; vale o maior rosto
    results = []
    for blob in frames:
        limits.check_deadline(deadline)
        frame_image = decode(blob, FACE_EDGE)
        limits.check_deadline(deadline)
        face = faces.analyse(frame_image, spoof=True, deadline=deadline)
        limits.check_deadline(deadline)
        cosine = faces.cosine(doc_face["embedding"], face["embedding"]) if face is not None and doc_face is not None else None
        limits.check_deadline(deadline)
        results.append({"face": face, "cosine": cosine, "spoof": face["spoof"] if face is not None else None})
    out = decision.decide({"face": doc_face} if doc_face else None, results)
    limits.check_deadline(deadline)
    out["engine"] = "yunet-2023mar/uniface-auraface-r100-4.4.1/minifasnet-v2+v1se"
    return out
