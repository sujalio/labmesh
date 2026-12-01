FROM nginx:1.27.5-alpine

RUN rm -f /etc/nginx/conf.d/default.conf

COPY api-gateway/nginx.conf /etc/nginx/nginx.conf
COPY api-gateway/conf.d/ /etc/nginx/conf.d/
COPY api-gateway/includes/ /etc/nginx/includes/

RUN nginx -t

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
