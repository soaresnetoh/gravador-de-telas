# Imagem do Gravador de telas: nginx servindo os arquivos estáticos do app.
FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js camera-fx.js storage.js styles.css sw.js version.js manifest.webmanifest /usr/share/nginx/html/
COPY assets/ /usr/share/nginx/html/assets/
COPY libs/ /usr/share/nginx/html/libs/

EXPOSE 8080
