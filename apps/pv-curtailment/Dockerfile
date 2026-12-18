FROM node:26.15.1-alpine AS base

FROM base AS build
WORKDIR /src/apps/pv-curtailment
COPY apps/pv-curtailment/package*.json ./
RUN npm ci
COPY apps/pv-curtailment/ ./
COPY libs/app-runtime/ /src/libs/app-runtime/
COPY libs/home-assistant/ /src/libs/home-assistant/
COPY libs/ui/ /src/libs/ui/
COPY libs/energy-prices/ /src/libs/energy-prices/
RUN npm run build

FROM base
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY apps/pv-curtailment/package*.json ./
RUN npm ci --omit=dev
COPY apps/pv-curtailment/server.js ./
COPY libs/app-runtime/ingress.mjs /libs/app-runtime/ingress.mjs
COPY --from=build /src/apps/pv-curtailment/build ./build
EXPOSE 3000
CMD ["node", "server.js"]
