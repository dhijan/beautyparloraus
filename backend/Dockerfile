FROM node:22-alpine

WORKDIR /app

# Sydney time for logs and any library that reads the OS timezone. The app
# also pins TZ itself (src/config/env.js).
RUN apk add --no-cache tzdata
ENV TZ=Australia/Sydney

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts

ENV NODE_ENV=production
EXPOSE 5000

# Run as the unprivileged user the node image provides.
USER node

CMD ["node", "src/server.js"]
