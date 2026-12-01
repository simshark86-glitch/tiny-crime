#!/bin/sh
# All'avvio del container scrive src/token.js dalla variabile MAPBOX_TOKEN.
set -eu
DEST=/usr/share/nginx/html/src/token.js
TOKEN="${MAPBOX_TOKEN:-}"
case "$TOKEN" in
  pk.*) ;;
  *)
    echo "Tiny Crime: MAPBOX_TOKEN mancante o non pubblico (deve iniziare con pk.)" >&2
    TOKEN=""
    ;;
esac
# Solo caratteri ammessi in un token: niente da iniettare nel file JavaScript.
if ! printf '%s' "$TOKEN" | grep -Eq '^[A-Za-z0-9._-]*$'; then
  echo "Tiny Crime: MAPBOX_TOKEN contiene caratteri non validi" >&2
  TOKEN=""
fi
printf 'window.MAPBOX_TOKEN_LOCALE = "%s";\n' "$TOKEN" > "$DEST"
