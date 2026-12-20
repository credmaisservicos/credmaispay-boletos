# Worker de visão (OCR + rosto) do projeto crediario. Prepare as dependências e os pesos fora da VPS.
# Base fixada por digest; dependências com hash (--require-hashes); pesos com SHA-256 (fetch_models.py).
FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c AS build
WORKDIR /build
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --no-deps --target /deps -r requirements.txt
COPY fetch_models.py models.json ./
RUN python fetch_models.py /models

FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c
# libgomp1 e libglib/gl: exigidos pelo onnxruntime e pelo OpenCV headless.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libglib2.0-0 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --no-create-home --uid 10001 vision
WORKDIR /app
COPY --from=build /deps /deps
COPY --from=build /models /app/models
COPY app.py engines.py decision.py limits.py /app/
ENV PYTHONPATH=/deps PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 \
    VISION_MODELS_DIR=/app/models PORT=8080
USER vision
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=15s --start-period=60s --retries=3 \
  CMD ["python", "-c", "import os,urllib.request;r=urllib.request.Request('http://127.0.0.1:8080/readyz',headers={'Authorization':'Bearer '+os.environ['VISION_TOKEN']});urllib.request.urlopen(r,timeout=12)"]
# Coolify's daily Docker cleanup removes every image without this label, even the one in use.
LABEL coolify.managed=true
CMD ["python", "app.py"]
