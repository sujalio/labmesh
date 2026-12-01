FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY services/request-service/package.json ./services/request-service/package.json
RUN npm ci --omit=dev --workspace=@labmesh/request-service
COPY services/request-service/src ./services/request-service/src
WORKDIR /app/services/request-service
USER node
ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001
CMD ["node", "src/server.js"]
