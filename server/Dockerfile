# RENTA API image for Render (or any Docker host).
# Includes Python + OpenCV so "Stitch room" can turn phone photos into a 360° panorama.

# ---- Build: compile TypeScript ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
# mongodb-memory-server is a test-only dependency; skip its MongoDB download.
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- Run ----
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production

# Python in its own virtualenv for the stitching script.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/stitch
COPY requirements.txt ./
RUN /opt/stitch/bin/pip install --no-cache-dir -r requirements.txt
ENV STITCH_PYTHON=/opt/stitch/bin/python

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY scripts/stitch_panorama.py ./scripts/stitch_panorama.py

# Only used when FILE_STORAGE=disk. On Render the disk is wiped on every deploy,
# so production uses FILE_STORAGE=mongo (files in MongoDB GridFS).
RUN mkdir -p storage && chown node:node storage
USER node

EXPOSE 5000
CMD ["node", "dist/server.js"]
