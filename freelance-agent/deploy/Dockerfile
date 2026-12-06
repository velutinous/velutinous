# Container image: the agent plus Claude Code. Client code runs inside this container, away from
# the host's files and credentials. Mount ./data as a volume so jobs survive restarts.
#   docker build -f deploy/Dockerfile -t freelance-agent .
#   docker run -d --restart=always -v $PWD/data:/app/data --env-file deploy/freelance-agent.env -p 127.0.0.1:8787:8787 -p 127.0.0.1:8788:8788 freelance-agent
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends git python3 python3-pytest ca-certificates && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code
WORKDIR /app
COPY . .
RUN useradd -m agent && mkdir -p data && chown -R agent /app
USER agent
ENV NODE_ENV=production
HEALTHCHECK --interval=60s CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings", "bin/agent.js", "run"]
