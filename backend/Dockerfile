FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt /app/
RUN pip install -r requirements.txt
RUN echo "Requirements installed"
RUN pip install workos
RUN pip install redis
RUN pip install types-docker
COPY backend /app/backend
COPY runner /app/runner
COPY spec /app/spec
COPY shared /app/shared

# Create static directories with proper permissions
RUN mkdir -p /app/static/uploads && chmod -R 755 /app/static

CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000"]
