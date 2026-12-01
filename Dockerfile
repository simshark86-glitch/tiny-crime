# Tiny Crime: file statici serviti da nginx.
# Il token Mapbox arriva all'avvio dalla variabile MAPBOX_TOKEN (vedi README).
FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-token-mapbox.sh /docker-entrypoint.d/40-token-mapbox.sh
COPY index.html style.css manifest.webmanifest sw.js /usr/share/nginx/html/
COPY icons/ /usr/share/nginx/html/icons/
COPY src/ /usr/share/nginx/html/src/

RUN chmod +x /docker-entrypoint.d/40-token-mapbox.sh \
    && touch /usr/share/nginx/html/src/token.js \
    && chown nginx /usr/share/nginx/html/src/token.js

EXPOSE 80
