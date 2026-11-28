# One image for the app and for the migration job (D-003).
#   App:        node server.js            (the default command)
#   Migrations: node scripts/migrate.mjs  (a separate command; a lifecycle job on Qovery)

FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM node:26-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:26-alpine AS app
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    MEMBER_OPEN=true \
    HOSTNAME=0.0.0.0

# Demo image: member pages sign visitors in automatically when DEMO_RESET_ENABLED
# and the server-side DEMO_KEY are configured. Override MEMBER_OPEN=false to disable.

# The standalone server, with only the node_modules it needs.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public

# Data files read at run time: exercises, thresholds, cues, berry values, seed.
COPY --from=build /app/data ./data

# The migration command and what it needs. Copied whole, because the standalone
# trace keeps only the parts of a package that the app itself imports.
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build /app/src/db/migrations ./src/db/migrations
COPY --from=deps /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
COPY --from=deps /app/node_modules/postgres ./node_modules/postgres

USER node
EXPOSE 3000
CMD ["node", "server.js"]
