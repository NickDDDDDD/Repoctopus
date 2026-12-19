FROM node:24-alpine AS runtime
RUN apk add --no-cache git bash ripgrep \
 && npm install --global --ignore-scripts --no-audit --no-fund @openai/codex@0.154.0 \
 && codex --version
ENV HOME=/tmp/home CODEX_HOME=/tmp/home/.codex GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 OPENSPEC_TELEMETRY=0 OPENSPEC_NO_UPDATE_CHECK=1 REPOCTOPUS_DASHBOARD=off
COPY capture.mjs proxy.mjs /opt/
RUN mkdir -p /trial && chown node:node /trial
USER node
WORKDIR /trial

FROM node:24-alpine AS candidate
WORKDIR /opt
COPY candidate.tgz .
RUN --mount=type=cache,target=/root/.npm npm install --ignore-scripts --no-audit --no-fund --omit=dev --fetch-retries=2 ./candidate.tgz

FROM runtime AS skill
USER root
RUN apk add --no-cache python3 jq
COPY --from=candidate /opt/node_modules /opt/node_modules
# Login shells reset PATH from /etc/profile. Publish only these two installed bins.
RUN ln -s /opt/node_modules/.bin/repoctopus /usr/local/bin/repoctopus \
 && ln -s /opt/node_modules/.bin/openspec /usr/local/bin/openspec
USER node
COPY steps.bash /opt/
COPY eval/ /opt/eval/
COPY .agents/ /opt/.agents/
ENV XDG_DATA_HOME=/trial/.state/data XDG_CONFIG_HOME=/trial/.state/config
WORKDIR /trial
