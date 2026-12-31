FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    SEALTH_DATA_DIR=/data \
    SEALTH_INGEST_PORT=8768 \
    SEALTH_WEB_PORT=8080

WORKDIR /app
COPY server/ server/
COPY web/ web/
COPY entrypoint.py ./

VOLUME ["/data"]
EXPOSE 8768 8080

ENTRYPOINT ["python", "entrypoint.py"]
CMD ["serve"]
