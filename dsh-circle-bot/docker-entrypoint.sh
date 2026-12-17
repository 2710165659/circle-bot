set -eu

profile="$DSH_HOME/profiles/cicle-bot-profile"
mkdir -p "$profile"
cp /opt/dsh/cicle-bot-profile/* "$profile/"
npm install --prefix "$profile" --offline --save-prod --no-package-lock --no-audit --no-fund /opt/dsh/dsh-plugin-*

CIRCLE_DSH_API_TOKEN=$(cat "$CIRCLE_DATA_DIR/config/dsh-token")
export CIRCLE_DSH_API_TOKEN
export CIRCLE_DSH_MCP_TOKEN="$CIRCLE_DSH_API_TOKEN"
exec node /opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js --profile cicle-bot-profile --port "$DSH_PORT" --no-open
