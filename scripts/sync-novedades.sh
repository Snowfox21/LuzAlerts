#!/usr/bin/env bash
# Baja los Releases de GitHub y los deja en web/novedades.json para /novedades.
#
# El repositorio es privado: el navegador del visitante ya no puede leer la API
# de GitHub, así que el VPS la consulta con un token y sirve el resultado como
# archivo estático (Caddy, mismo origen).
#
# Token: fine-grained, solo este repositorio, permiso «Contents: Read-only».
# Se lee de $GITHUB_TOKEN o del archivo $TOKEN_FILE (por defecto
# /opt/luzalerts/.novedades-token, chmod 600). Nunca va al repositorio.
#
# Cron en el VPS (/etc/cron.d/luzalerts-novedades):
#   */10 * * * * root /opt/luzalerts/scripts/sync-novedades.sh >>/var/log/luzalerts-novedades.log 2>&1
#
# Si la API falla, el archivo anterior queda como está (escritura atómica).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="${REPO:-Snowfox21/LuzAlerts}"
OUT="${OUT:-$ROOT/web/novedades.json}"
TOKEN_FILE="${TOKEN_FILE:-/opt/luzalerts/.novedades-token}"

if [ -z "${GITHUB_TOKEN:-}" ]; then
  if [ ! -r "$TOKEN_FILE" ]; then
    echo "$(date '+%FT%T%z') sin token: definí GITHUB_TOKEN o creá $TOKEN_FILE" >&2
    exit 1
  fi
  GITHUB_TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
fi

TMP="$(mktemp "${OUT}.XXXXXX")"
trap 'rm -f "$TMP" "$TMP.raw"' EXIT

curl -fsS --max-time 30 \
  -H "Authorization: Bearer $GITHUB_TOKEN" \
  -H 'Accept: application/vnd.github+json' \
  -H 'X-GitHub-Api-Version: 2022-11-28' \
  "https://api.github.com/repos/$REPO/releases?per_page=100" > "$TMP.raw"

# Solo los campos que usa la página; borradores fuera (no son públicos).
python3 - "$TMP.raw" "$TMP" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
if not isinstance(data, list):
    sys.exit("respuesta inesperada de la API")
keep = ("tag_name", "name", "body", "created_at", "published_at", "draft", "prerelease")
out = [{k: r.get(k) for k in keep} for r in data if not r.get("draft")]
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False)
PY

chmod 644 "$TMP"
mv -f "$TMP" "$OUT"
echo "$(date '+%FT%T%z') ok: $(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))))' "$OUT") releases -> $OUT"
