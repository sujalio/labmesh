FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
COPY services/job-service/package.json ./services/job-service/package.json
RUN npm ci --omit=dev --workspace=@labmesh/job-service
COPY services/job-service/src ./services/job-service/src
WORKDIR /app/services/job-service
USER node
ENV NODE_ENV=production
ENV PORT=3004
EXPOSE 3004
CMD ["node", "src/server.js"]
