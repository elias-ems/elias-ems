FROM node:24-alpine AS build
WORKDIR /src/apps/elias-ems
COPY apps/elias-ems/package*.json ./
RUN npm ci
COPY apps/elias-ems/ ./
COPY apps/helper-pv-curtail/app/shared/ ../helper-pv-curtail/app/shared/
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
RUN apk add --no-cache su-exec
COPY apps/elias-ems/package*.json ./
RUN npm ci --omit=dev
COPY apps/elias-ems/server.js apps/elias-ems/start.sh ./
COPY --from=build /src/apps/elias-ems/build ./build
EXPOSE 3000
CMD ["sh", "start.sh"]
