# syntax=docker/dockerfile:1

# ---- Build stage: install all deps and compile client + server ----
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---- Production deps: lean install of runtime deps only ----
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- Runtime ----
FROM node:24-alpine

RUN apk add --no-cache ca-certificates wget && \
  wget -O /usr/local/share/ca-certificates/aws-rds-global-bundle.crt \
    https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem && \
  update-ca-certificates && \
  addgroup --system webapp && \
  adduser --system webapp -g webapp

WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
# Demo show data for SHOWS_FILE (DB-less) deployments. Harmless when Postgres is used.
COPY --from=build /app/data ./data
COPY package.json ./

USER webapp
ENV NODE_ENV=production
# Trust the RDS CA bundle so pg can verify TLS connections to AWS RDS Postgres.
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/aws-rds-global-bundle.crt
EXPOSE 3000
CMD ["node", "dist/server/index.js"]
