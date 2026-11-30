FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npx tsc -p .
ENV NODE_ENV=production
USER node
EXPOSE 4009
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/setup-role.js && exec node dist/server.js"]
