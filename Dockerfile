# Optional generic hosting recipe. Not used to run this Replit workspace.
FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
# Publishable key is public build configuration; NEVER pass a secret key as a build arg.
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_CLERK_PROXY_URL=""
ARG VITE_AUTH_PROVIDER=local
ENV VITE_AUTH_PROVIDER=$VITE_AUTH_PROVIDER
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY
ENV VITE_CLERK_PROXY_URL=$VITE_CLERK_PROXY_URL
RUN pnpm run typecheck:libs && pnpm --filter @workspace/api-server run build
RUN PORT=8080 BASE_PATH=/ pnpm --filter @workspace/dgt-lead-engine run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 SERVE_WEB=true
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
