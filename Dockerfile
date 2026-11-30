FROM node:20-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install
COPY . .
ENV DATABASE_URL=file:/data/voxlive.db
RUN npx prisma generate && npx vite build && mkdir -p /data /app/uploads
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["sh", "-c", "npx prisma db push && npm run db:seed && npm start"]
