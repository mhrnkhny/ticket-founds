# Development image for `docker compose --profile app`. Not used for production (Vercel builds the web app).
FROM node:24-alpine
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
