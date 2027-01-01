FROM postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93 AS postgres
RUN apk upgrade --no-cache && rm /usr/local/bin/gosu
USER postgres

FROM redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe AS redis
RUN apk upgrade --no-cache
USER redis

FROM qdrant/qdrant:v1.21.0@sha256:2cbc4543e574deb7df55e41eea0acfe577765ed5c3eebd850e9b6000466aeb23 AS qdrant
RUN apt-get update && apt-get -y upgrade && rm -rf /var/lib/apt/lists/* /qdrant/static
