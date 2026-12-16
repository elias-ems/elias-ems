FROM node:26.12.0-alpine AS base

FROM base AS build
WORKDIR /src/apps/superstroom
COPY apps/superstroom/package*.json ./
RUN npm ci
COPY apps/superstroom/ ./
COPY libs/app-runtime/ /src/libs/app-runtime/
COPY libs/home-assistant/ /src/libs/home-assistant/
COPY libs/ui/ /src/libs/ui/
COPY libs/energy-prices/ /src/libs/energy-prices/
RUN npm run build

FROM base
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
RUN apk add --no-cache su-exec
COPY apps/superstroom/package*.json ./
RUN npm ci --omit=dev
COPY apps/superstroom/server.js apps/superstroom/start.sh ./
COPY libs/app-runtime/ingress.mjs /libs/app-runtime/ingress.mjs
COPY --from=build /src/apps/superstroom/build ./build
EXPOSE 3000
CMD ["sh", "start.sh"]
