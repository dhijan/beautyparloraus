FROM node:22-alpine

WORKDIR /app

# tzdata: Sydney time for logs and any library that reads the OS timezone.
# postgresql16-client: pg_dump for the "Download database backup" button.
RUN apk add --no-cache tzdata postgresql16-client
ENV TZ=Australia/Sydney

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts

# Uploaded pictures and videos. docker-compose mounts a named volume here so
# they survive restarts, rebuilds and updates.
RUN mkdir -p /app/media && chown -R node:node /app/media
ENV MEDIA_DIR=/app/media

ENV NODE_ENV=production
EXPOSE 5000

# Run as the unprivileged user the node image provides.
USER node

CMD ["node", "src/server.js"]
