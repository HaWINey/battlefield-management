#!/usr/bin/env bash
# Installe et démarre le pont terminal (service systemd utilisateur).
# Usage : bash terminal-bridge/installer.sh
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "→ Installation de l'unité systemd (utilisateur)…"
mkdir -p ~/.config/systemd/user
sed "s#__DEPOT__#$(dirname "$DIR")#g" "$DIR/crm-terminal-bridge.service" > ~/.config/systemd/user/crm-terminal-bridge.service
systemctl --user daemon-reload
systemctl --user enable --now crm-terminal-bridge

sleep 1.5
echo "→ État du service :"
systemctl --user --no-pager --lines 0 status crm-terminal-bridge | head -3

echo "→ Test de santé :"
if curl -sf -m 3 localhost:7681/health; then
  echo
  echo "✅ Pont opérationnel — recharge la page /terminal du CRM"
else
  echo "❌ Le pont ne répond pas. Journal :"
  journalctl --user -u crm-terminal-bridge -n 20 --no-pager
  exit 1
fi

echo "→ Persistance sans session SSH (linger)…"
if loginctl enable-linger "$USER" 2>/dev/null; then
  echo "✅ linger activé"
else
  echo "⚠️  linger refusé — lance :  sudo loginctl enable-linger $USER"
fi
