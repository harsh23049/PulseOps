FROM python:3.14-slim-bookworm@sha256:4d84f2ac464feeb211ba2fdc3e8766446938404b01ab71b16171404119d20b85 AS base
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends curl
COPY ai-service/download_model.py ai-service/requirements.txt ./
RUN python download_model.py
RUN pip install --no-cache-dir -r requirements.txt && pip check
FROM base
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local /usr/local
# Remote Qdrant only. Omit the optional SQLite extension and packaging tools.
RUN python -m pip uninstall -y pip && apt-get purge -y libsqlite3-0 && rm -rf /usr/local/lib/python3.14/ensurepip /usr/local/lib/python3.14/sqlite3 /usr/local/lib/python3.14/lib-dynload/_sqlite3*.so
COPY --from=build --chown=10001:10001 /app/.models .models
COPY ai-service/app app
USER 10001:10001
RUN python -c "import onnxruntime, google.genai, pypdf, uvicorn"
ENV AI_SERVICE_ENV=production
HEALTHCHECK --interval=15s --timeout=6s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/ready',timeout=5)"
CMD ["python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log"]
