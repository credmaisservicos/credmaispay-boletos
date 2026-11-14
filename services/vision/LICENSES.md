# Licenças dos componentes do worker de visão (conferidas em 14/11/2026)

| Componente | Versão fixada | Licença | Fonte |
|---|---|---|---|
| YuNet `face_detection_yunet_2023mar.onnx` | opencv_zoo @ 48b10fa | MIT (Shiqi Yu) | github.com/opencv/opencv_zoo/models/face_detection_yunet/LICENSE |
| SFace `face_recognition_sface_2021dec.onnx` | opencv_zoo @ 48b10fa | Apache-2.0 | github.com/opencv/opencv_zoo/models/face_recognition_sface/LICENSE |
| MiniFASNetV2 / V1SE (ONNX) | yakhyo/face-anti-spoofing, release `weights` | Apache-2.0 (repositório; baseado em minivision-ai/Silent-Face-Anti-Spoofing, Apache-2.0) | github.com/yakhyo/face-anti-spoofing/LICENSE |
| RapidOCR + PP-OCRv4 (det/rec/cls ONNX embutidos no wheel) | rapidocr-onnxruntime 1.4.4 | Apache-2.0 | pypi.org/project/rapidocr-onnxruntime |
| onnxruntime | 1.22.1 | MIT | |
| opencv-python-headless | 4.11.0.86 | Apache-2.0 (binários OpenCV; contém FFmpeg LGPL) | |
| pypdfium2 / PDFium | 5.15.2 | Apache-2.0 ou BSD-3 (PDFium) | |
| numpy, Pillow, shapely, pyclipper, PyYAML | ver requirements.txt | BSD / HPND / MIT | |

Pontos de atenção:
- Os pesos MiniFASNet foram treinados pela minivision em conjuntos não públicos; a licença Apache-2.0 cobre o uso, mas não garante desempenho. Eles são só sinal auxiliar.
- O dado biométrico que o serviço recebe nunca é gravado em disco nem em log (processamento em memória).
- Nenhum peso exige API paga, GPU ou conta externa.
