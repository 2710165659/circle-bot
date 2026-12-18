set -eu

profile="$DSH_HOME/profiles/cicle-bot-profile"
mkdir -p "$profile"
cp /opt/dsh/cicle-bot-profile/* "$profile/"
npm install --prefix "$profile" --offline --save-prod --no-package-lock --no-audit --no-fund /opt/dsh/dsh-plugin-*

exec node /opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js --profile cicle-bot-profile --port 47999 --no-open
