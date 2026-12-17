set -eu

token="$CIRCLE_PROVIDER_DIR/dsh-token"
mkdir -p "$CIRCLE_PROVIDER_DIR"
if [ ! -s "$token" ]; then
    node -e 'require("node:fs").writeFileSync(process.argv[1], require("node:crypto").randomBytes(32).toString("hex"), {mode: 0o600})' "$token.tmp"
    mv "$token.tmp" "$token"
fi
CIRCLE_DSH_API_TOKEN=$(cat "$token")
export CIRCLE_DSH_API_TOKEN
exec node dist/server/index.js
