FROM node:24-alpine
WORKDIR /app
COPY server.mjs doctor.mjs energy-prices.mjs energy-prices.client.mjs style.css icon.svg logo.svg ./
COPY fonts/ ./fonts/
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
