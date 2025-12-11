#!/bin/bash
# Build Runner v2 Docker image from parent directory context

# Navigate to parent directory
cd ..

# Build the Docker image
docker build -f runner-v2/Dockerfile -t runner-v2:latest .

echo "Docker image built successfully!"
echo "To run the container:"
echo "  docker run -p 9222:9222 runner-v2:latest"
