FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: no native postinstalls needed, and it skips the nuxt
# prepare hook which is meaningless in the agent image.
RUN npm ci --omit=dev --ignore-scripts
COPY agent ./agent
COPY mcp ./mcp
COPY shared ./shared
ENV NODE_ENV=production
USER node
CMD ["node", "agent/index.ts"]
