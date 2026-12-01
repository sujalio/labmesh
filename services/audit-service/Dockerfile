FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY services/audit-service/package.json ./services/audit-service/package.json
RUN npm ci --omit=dev --workspace=@labmesh/audit-service
COPY services/audit-service/src ./services/audit-service/src
WORKDIR /app/services/audit-service
USER node
ENV NODE_ENV=production
ENV PORT=3006
EXPOSE 3006
CMD ["node", "src/server.js"]
