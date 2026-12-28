# Agram server (API + realtime + web UI). Used for the AWS server (deploy/aws) and for self-hosting (docker-compose.yml).
FROM public.ecr.aws/docker/library/node:22-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM public.ecr.aws/docker/library/node:22-slim
ENV NODE_ENV=production PORT=4300 QC_DATA_DIR=/data
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist
RUN chmod 755 docker-entry.sh && mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 4300
# Lets Docker (and "docker ps") see when the server stops answering
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4300)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/server/docker-entry.sh"]
CMD ["node", "--no-warnings=ExperimentalWarning", "src/index.js"]
