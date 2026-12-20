FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY package.json server.cjs coach-api.cjs ./
COPY public ./public
USER node
EXPOSE 8787
CMD ["node", "server.cjs"]
