#!/bin/bash
# instalar-mac.sh — deja todo listo para correr Casa Clips en macOS (Apple Silicon o Intel).
# Instala: ffmpeg (Homebrew) y un entorno de Python propio en ./herramientas/venv con
# faster-whisper, OpenCV, numpy, scipy, Pillow, onnxruntime y yt-dlp; y el modelo de caras YuNet.
# El modelo de Whisper (small, ~460 MB) se baja solo la primera vez que se transcribe, a ./herramientas/modelos.
# Se puede correr varias veces: solo instala lo que falta.
set -euo pipefail
cd "$(dirname "$0")"
H="$PWD/herramientas"
mkdir -p "$H/modelos"

echo "== 1/4 ffmpeg"
if ! command -v ffmpeg >/dev/null 2>&1; then
  command -v brew >/dev/null 2>&1 || { echo "ERROR: falta Homebrew (https://brew.sh)"; exit 1; }
  brew install ffmpeg
fi
ffmpeg -hide_banner -filters 2>/dev/null | grep -q " ass " || echo "AVISO: este ffmpeg no trae el filtro 'ass' (libass): los subtítulos no se podrán quemar."

echo "== 2/4 Python (3.11 o 3.12)"
PYBASE=""
for c in python3.12 python3.11; do command -v "$c" >/dev/null 2>&1 && { PYBASE="$(command -v "$c")"; break; }; done
if [ -z "$PYBASE" ]; then brew install python@3.12; PYBASE="$(brew --prefix)/bin/python3.12"; fi
[ -x "$H/venv/bin/python" ] || "$PYBASE" -m venv "$H/venv"

echo "== 3/4 Paquetes de Python"
"$H/venv/bin/python" -m pip install --quiet --upgrade pip
"$H/venv/bin/python" -m pip install --quiet --upgrade \
  faster-whisper opencv-python-headless numpy scipy pillow onnxruntime yt-dlp

echo "== 4/4 Modelo de caras YuNet"
Y="$H/modelos/face_yunet.onnx"
if [ ! -s "$Y" ]; then
  curl -fL --retry 3 -o "$Y" \
    "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
fi

"$H/venv/bin/python" -c "import faster_whisper, cv2, numpy; print('OK python:', cv2.__version__)"
echo "LISTO. Abre el panel con: ./ABRIR_PANEL.command"
