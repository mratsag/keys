FROM node:24-bookworm-slim
WORKDIR /app
COPY server.mjs ./
COPY public ./public
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]

