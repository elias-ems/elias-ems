FROM node:24-alpine
WORKDIR /app
RUN apk add --no-cache su-exec
COPY server.mjs price-settings.mjs price-settings.client.mjs start.sh doctor.mjs energy-history.mjs energy-prices.mjs energy-prices.client.mjs style.css icon.svg logo.svg ./
COPY fonts/ ./fonts/
EXPOSE 3000
CMD ["sh", "start.sh"]
