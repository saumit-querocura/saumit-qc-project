# X-factor server (API + realtime + web UI). Used for the cloud (fly.toml) and for self-hosting (docker-compose.yml).
FROM node:22-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production PORT=4300 QC_DATA_DIR=/data
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist
VOLUME /data
EXPOSE 4300
CMD ["node", "--no-warnings=ExperimentalWarning", "src/index.js"]
