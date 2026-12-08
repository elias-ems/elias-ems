# Serves catalog version 0.1.30 until the first prebuilt image is published.
FROM node:24-alpine AS build
WORKDIR /app
RUN wget -O /tmp/helper.tar.gz https://codeload.github.com/elias-ems/elias-ems/tar.gz/2f718b3126d83d73636f54e83d16397b88e93302 \
    && echo '6c83f22a3d0d2009f3fa9f8e56b89b537d99d7980b109111a6a1d5be344d64fc  /tmp/helper.tar.gz' | sha256sum -c - \
    && tar -xzf /tmp/helper.tar.gz --strip-components=3 \
    elias-ems-2f718b3126d83d73636f54e83d16397b88e93302/apps/helper-pv-curtail \
    && rm /tmp/helper.tar.gz
RUN npm ci && npm run build

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /app/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/server.js ./
COPY --from=build /app/build ./build
EXPOSE 3000
CMD ["node", "server.js"]
