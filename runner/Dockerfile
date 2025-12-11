FROM --platform=linux/arm64 debian:bullseye

# Set non-interactive installation
ENV DEBIAN_FRONTEND=noninteractive
ENV TZ=Etc/UTC

# Set default S3 configuration
ENV S3_BUCKET=keystone-runs-dev-west1
# ENV AWS_REGION=us-west-2

# Backend API configuration (for AI assertions)
# RUNNER_API_KEY should be set at runtime via environment variable
# to authenticate with the backend API
ENV RUNNER_API_KEY=1234567890
# AWS credentials should be set at runtime, not hardcoded
ENV AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}
ENV S3_BUCKET=keystone-runs-dev-west1-west1

ENV AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}



# ENV BACKEND_URL=https://api.keystone.example.com

# Debug logging configuration
# Set RRWEB_DEBUG=true to enable verbose rrweb event logging
# ENV RRWEB_DEBUG=false

# Install dependencies and Chromium for ARM64
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        wget \
        gnupg \
        ca-certificates \
        curl \
        iproute2 \
        iputils-ping \
        net-tools \
        fonts-liberation \
        libgbm1 \
        libu2f-udev \
        libgtk-3-0 \
        xvfb \
        # Install Chromium from Debian repos (no snap!)
        chromium \
        chromium-driver && \
    # Create compatibility symlinks
    ln -sf /usr/bin/chromium /usr/bin/chromium-browser && \
    ln -sf /usr/bin/chromium /usr/bin/google-chrome && \
    ln -sf /usr/bin/chromium /usr/bin/google-chrome-stable && \
    # Install Node.js 18.x
    curl -fsSL https://deb.nodesource.com/setup_18.x | bash - && \
    apt-get install -y nodejs && \
    # Clean up
    apt-get clean && rm -rf /var/lib/apt/lists/*

# Set up app directory
WORKDIR /app

# Copy shared steps
COPY shared/steps /app/shared/steps

# Copy the entire runner directory
COPY runner /app/runner

# Install JavaScript dependencies
RUN cd /app/runner && npm ci

# Create script directory
WORKDIR /app/runner

# Expose Chrome debug port
EXPOSE 9222

# Run the runner
CMD ["node", "agent.js"]
