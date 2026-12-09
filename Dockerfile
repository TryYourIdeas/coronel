FROM node:26-slim AS migrate
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY drizzle ./drizzle
COPY scripts ./scripts
CMD ["npm", "run", "db:migrate"]

FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY nuxt.config.ts tsconfig.json ./
COPY app ./app
COPY server ./server
COPY shared ./shared
COPY mcp ./mcp
COPY public ./public
RUN npm run build

FROM node:26-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NITRO_HOST=0.0.0.0 \
    PORT=3100
COPY --from=build /app/.output ./.output
# AFM subagent definitions are served to the Agents area UI by /api/agents.
COPY agent/agents ./agent/agents
USER node
EXPOSE 3100
CMD ["node", ".output/server/index.mjs"]