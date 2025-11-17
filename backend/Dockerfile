# Multi-stage Docker build for LeadForge Backend
FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files and TypeScript config
COPY package*.json ./
COPY tsconfig.json ./

# Install all dependencies (including dev dependencies for TypeScript)
RUN npm ci && npm cache clean --force

# Copy source code
COPY . .

# Build TypeScript
RUN npm run build

# Install only production dependencies
RUN rm -rf node_modules && \
    npm ci --only=production && \
    npm cache clean --force

# Production stage
FROM node:18-alpine AS production

# Create app user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S leadforge -u 1001

# Set working directory
WORKDIR /app

# Install dumb-init for proper signal handling
RUN apk add --no-cache dumb-init

# Copy node_modules from builder stage
COPY --from=builder --chown=leadforge:nodejs /app/node_modules ./node_modules

# Copy built application code
COPY --from=builder --chown=leadforge:nodejs /app/dist ./dist

# Copy package.json for startup
COPY --chown=leadforge:nodejs package*.json ./

# Create logs directory
RUN mkdir -p logs && chown leadforge:nodejs logs

# Set environment variables
ENV NODE_ENV=production
ENV PORT=3000

# Expose port
EXPOSE 3000

# Switch to non-root user
USER leadforge

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3000/health', (res) => { process.exit(res.statusCode === 200 ? 0 : 1) })"

# Start the application
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
