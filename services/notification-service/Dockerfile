FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY services/notification-service/package.json ./services/notification-service/package.json
RUN npm ci --omit=dev --workspace=@labmesh/notification-service
COPY services/notification-service/src ./services/notification-service/src
WORKDIR /app/services/notification-service
USER node
ENV NODE_ENV=production
ENV PORT=3005
EXPOSE 3005
CMD ["node", "src/server.js"]
