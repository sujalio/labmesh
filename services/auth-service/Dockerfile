# ==============================================================================
# Auth Service Shell Dockerfile (Node.js 24 Alpine)
# ==============================================================================

FROM node:24-alpine AS runner

WORKDIR /app

# Copy package descriptors for monorepo workspace installation
COPY package.json package-lock.json ./
COPY services/auth-service/package.json ./services/auth-service/

# Install production dependencies for auth-service workspace
RUN npm ci --omit=dev --workspace=@labmesh/auth-service

# Copy application source code
COPY services/auth-service/src ./services/auth-service/src

# Set working directory to auth-service workspace
WORKDIR /app/services/auth-service

# Run as non-root user for security
USER node

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "src/index.js"]
