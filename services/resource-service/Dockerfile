FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY services/resource-service/package.json ./services/resource-service/package.json
RUN npm ci --omit=dev --workspace=@labmesh/resource-service
COPY services/resource-service/src ./services/resource-service/src
WORKDIR /app/services/resource-service
USER node
ENV NODE_ENV=production
ENV PORT=3002
EXPOSE 3002
CMD ["node", "src/server.js"]
