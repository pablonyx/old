FROM node:18-slim

# Build arguments
ARG REDIS_URL=""

# Install dependencies for Playwright
RUN apt-get update && apt-get install -y \
    wget \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libgcc1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libstdc++6 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    lsb-release \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

# Install pnpm (matching lockfile version)
RUN npm install -g pnpm@9

WORKDIR /app

# Copy workspace files (when building from parent directory)
COPY pnpm-lock.yaml pnpm-workspace.yaml ./

# Copy runner-v2 package.json
COPY runner-v2/package.json ./runner-v2/

# Install dependencies
RUN pnpm install --frozen-lockfile --filter runner-v2...

# Copy source code
COPY runner-v2 ./runner-v2/

# Copy default organization variables
COPY runner-v2/config/default-vars.env ./runner-v2/config/

# Build TypeScript
RUN cd runner-v2 && pnpm run build

# Copy canvas spoof to dist
RUN cd runner-v2 && mkdir -p dist/utils && cp utils/canvasSpoof.js dist/utils/

# Install Playwright browsers
RUN cd runner-v2 && npx playwright install chromium

WORKDIR /app/runner-v2

# Pass through environment variables
ENV REDIS_URL=$REDIS_URL
ENV ANTHROPIC_API_KEY=""
# Container-specific environment
ENV CONTAINER=true
ENV HEADLESS=true

ENV RUNNER_API_KEY=""
ENV AWS_REGION=us-west-1


# Expose WebSocket port
EXPOSE 9222

# Start the runner
CMD ["node", "dist/start.js"]
#
