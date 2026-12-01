FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY workers/execution-worker/package.json ./workers/execution-worker/package.json
RUN npm ci --omit=dev --workspace=@labmesh/execution-worker
COPY workers/execution-worker/src ./workers/execution-worker/src
WORKDIR /app/workers/execution-worker
USER node
ENV NODE_ENV=production
ENV PORT=3100
EXPOSE 3100
CMD ["node", "src/server.js"]
