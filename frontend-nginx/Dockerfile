FROM nginx:1.27-alpine

# Nginx config
COPY frontend-nginx/default.conf /etc/nginx/conf.d/default.conf

# Static site files
COPY frontend/ /usr/share/nginx/html/

EXPOSE 80
