#!/usr/bin/env bash
# One-time setup on a fresh Ubuntu 24.04 server (tested target: Oracle Always Free Ampere A1,
# also fine on any small x86/ARM VPS). Run as a sudo-capable user:
#   curl -fsSL <raw url of this file> -o setup.sh && bash setup.sh <git-url> <branch>
# Installs Node 22, git, Claude Code; creates user "agent"; installs the systemd unit.
# Afterwards: log Claude Code in as "agent" and fill /etc/freelance-agent.env (see the end).
set -euo pipefail
REPO="${1:?git url}"; BRANCH="${2:-main}"
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl git python3 python3-pytest
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
sudo npm install -g @anthropic-ai/claude-code
id agent >/dev/null 2>&1 || sudo useradd -m -s /bin/bash agent
sudo mkdir -p /opt/freelance-agent && sudo chown agent:agent /opt/freelance-agent
sudo -u agent git clone --branch "$BRANCH" "$REPO" /opt/freelance-agent 2>/dev/null || sudo -u agent git -C /opt/freelance-agent pull
APP=/opt/freelance-agent/freelance-agent
[ -d "$APP" ] || APP=/opt/freelance-agent
sudo -u agent mkdir -p "$APP/data"
[ -f "$APP/config.json" ] || sudo -u agent cp "$APP/config.example.json" "$APP/config.json"
sudo -u agent bash -c "cd $APP && npm test"
if [ ! -f /etc/freelance-agent.env ]; then
  TOKEN=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  echo "AGENT_DASHBOARD_TOKEN=$TOKEN" | sudo tee /etc/freelance-agent.env >/dev/null
  sudo chmod 600 /etc/freelance-agent.env
fi
sed "s#/opt/freelance-agent/freelance-agent#$APP#g" "$APP/deploy/freelance-agent.service" | sudo tee /etc/systemd/system/freelance-agent.service >/dev/null
sudo systemctl daemon-reload
cat <<MSG
Done. Next:
 1. sudo -u agent claude setup-token   (then add CLAUDE_CODE_OAUTH_TOKEN=... to /etc/freelance-agent.env)
 2. add TELEGRAM_BOT_TOKEN=... to /etc/freelance-agent.env and set notify.telegram in $APP/config.json
 3. sudo systemctl enable --now freelance-agent && curl -s http://127.0.0.1:8787/health
The dashboard and form listen on 127.0.0.1 only. Reach the dashboard with: ssh -L 8787:127.0.0.1:8787 <server>
MSG
