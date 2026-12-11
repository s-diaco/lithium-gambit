FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server server
COPY public public
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server/index.js"]
