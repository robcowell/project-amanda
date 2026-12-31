# Build the page first (`npm run build` in web/), then, from web/:
#   docker build -f server/Dockerfile -t amanda .
FROM node:22-slim
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server/*.js ./
# The prompts and the preset rules are shared with the browser, so there is one copy.
COPY src/brain/prompts.js src/brain/director.js src/brain/protocol.js /app/src/brain/
COPY package.json /app/
COPY dist /app/dist
RUN node precompress.js
ENV NODE_ENV=production PORT=8080 STATE_FILE=/data/spend.json
EXPOSE 8080
# A mounted disk usually belongs to root: hand it over, then stop being root.
CMD ["sh", "-c", "mkdir -p /data; chown node /data 2>/dev/null; exec setpriv --reuid=node --regid=node --clear-groups node index.js"]
