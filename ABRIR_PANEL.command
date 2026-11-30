#!/bin/bash
# ABRIR_PANEL.command — versión Mac de ABRIR_PANEL.bat. Doble clic en el Finder (o ./ABRIR_PANEL.command en la Terminal).
# Arranca el panel en http://localhost:4181 en segundo plano y abre el navegador. Log: _notas/panel.log
# Para apagarlo: ./ABRIR_PANEL.command --apagar     ·  Sin abrir el navegador: --nobrowser
cd "$(dirname "$0")"
export GTA_DIR="$PWD"
export PANEL_PORT="${PANEL_PORT:-4181}"
URL="http://localhost:$PANEL_PORT"
PIDF="_notas/panel.pid"
mkdir -p _notas

# Node (también el de nvm, que no está en el PATH al abrir con doble clic)
if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi
command -v node >/dev/null 2>&1 || { echo "No encuentro Node.js. Instálalo (brew install node)."; read -r -p "Enter para cerrar"; exit 1; }
command -v ffmpeg >/dev/null 2>&1 || echo "AVISO: falta ffmpeg. Corre ./instalar-mac.sh"
[ -x herramientas/venv/bin/python ] || echo "AVISO: falta el entorno de Python. Corre ./instalar-mac.sh"

if [ "$1" = "--apagar" ]; then
  [ -f "$PIDF" ] && kill "$(cat "$PIDF")" 2>/dev/null && echo "Panel apagado." || echo "El panel no estaba encendido."
  rm -f "$PIDF"; exit 0
fi

if curl -s -o /dev/null "$URL/api/config"; then
  echo "El panel ya estaba encendido: $URL"
else
  echo "Arrancando el panel…"
  nohup node panel/server.mjs --port "$PANEL_PORT" >> _notas/panel.log 2>&1 &
  echo $! > "$PIDF"
  for _ in $(seq 1 45); do curl -s -o /dev/null "$URL/api/config" && break; sleep 1; done
  curl -s -o /dev/null "$URL/api/config" || { echo "El panel no arrancó. Mira _notas/panel.log:"; tail -20 _notas/panel.log; exit 1; }
  echo "Listo: $URL   (para apagarlo: ./ABRIR_PANEL.command --apagar)"
fi
[ "$1" = "--nobrowser" ] || open "$URL"
